import { EventEmitter } from "node:events";
import { WebSocket } from "ws";
import type { HaAreaEntry, HaDeviceEntry, HaEntityEntry, HaRegistries, HaState, HaStatus } from "@homeradar/core";
import { applyEntitiesEvent, type EntitiesEvent } from "./compressed";

/**
 * A small Home Assistant WebSocket API client: authenticate, read the
 * registries and states, then follow the entities we care about with
 * `subscribe_entities`. Reconnects on its own.
 *
 * https://developers.home-assistant.io/docs/api/websocket
 */

export interface HomeAssistantClientOptions {
  /** ws://host:8123/api/websocket, or ws://supervisor/core/websocket inside an add-on. */
  url: string;
  token: string;
  log?: (message: string) => void;
  minRetryMs?: number;
  maxRetryMs?: number;
  /** How long to wait for an answer to a command. */
  commandTimeoutMs?: number;
  /** How often to check Home Assistant still answers. Default 30 s. */
  pingIntervalMs?: number;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export interface HomeAssistantClientEvents {
  status: [status: HaStatus, message: string | undefined];
  /** States and registries were (re)loaded. */
  discovery: [];
  /** Watched entities changed. */
  states: [entityIds: string[]];
}

const REGISTRY_EVENTS = ["entity_registry_updated", "device_registry_updated", "area_registry_updated"];

export class HomeAssistantClient extends EventEmitter<HomeAssistantClientEvents> {
  status: HaStatus = "connecting";
  statusMessage: string | undefined;
  haVersion: string | null = null;
  /** Every entity from the last get_states, kept current for watched ones. */
  readonly states = new Map<string, HaState>();
  registries: HaRegistries = {};

  private socket: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private subscriptions = new Map<number, (event: unknown) => void>();
  private entitySubscription: number | null = null;
  private watched: string[] = [];
  private stopped = true;
  private retryMs: number;
  private retryTimer: NodeJS.Timeout | null = null;
  private reloadTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: HomeAssistantClientOptions) {
    super();
    this.retryMs = options.minRetryMs ?? 1_000;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    for (const timer of [this.retryTimer, this.reloadTimer, this.pingTimer]) if (timer) clearTimeout(timer);
    this.retryTimer = this.reloadTimer = this.pingTimer = null;
    this.socket?.removeAllListeners();
    this.socket?.terminate();
    this.socket = null;
    this.failPending("Client stopped");
  }

  /** Follow these entities live. Re-subscribes only when the list changes. */
  async setWatched(entityIds: string[]): Promise<void> {
    const sorted = [...new Set(entityIds)].sort();
    if (sorted.join("|") === this.watched.join("|") && this.entitySubscription !== null) return;
    this.watched = sorted;
    if (this.status === "connected") await this.subscribeEntities();
  }

  private log(message: string): void {
    this.options.log?.(message);
  }

  private setStatus(status: HaStatus, message?: string): void {
    if (status === this.status && message === this.statusMessage) return;
    this.status = status;
    this.statusMessage = message;
    this.emit("status", status, message);
  }

  private open(): void {
    if (this.stopped) return;
    this.setStatus("connecting");
    const socket = new WebSocket(this.options.url, { handshakeTimeout: 10_000, maxPayload: 64 * 1024 * 1024 });
    this.socket = socket;
    socket.on("message", (data) => {
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(data.toString()) as Record<string, unknown>;
      } catch {
        return;
      }
      this.handle(socket, message);
    });
    socket.on("close", () => this.closed(socket));
    socket.on("error", (error) => {
      this.log(`Home Assistant connection error: ${error.message}`);
      this.closed(socket);
    });
  }

  private closed(socket: WebSocket): void {
    if (socket !== this.socket) return;
    socket.removeAllListeners();
    socket.terminate();
    this.socket = null;
    this.entitySubscription = null;
    this.subscriptions.clear();
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.failPending("Connection closed");
    if (this.stopped) return;
    // A rejected token won't fix itself; try again rarely.
    const delay = this.status === "auth_failed" ? 60_000 : this.retryMs;
    if (this.status !== "auth_failed") {
      this.setStatus("error", "Can't reach Home Assistant. Retrying…");
      this.retryMs = Math.min(this.options.maxRetryMs ?? 30_000, this.retryMs * 2);
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
  }

  private handle(socket: WebSocket, message: Record<string, unknown>): void {
    switch (message.type) {
      case "auth_required":
        this.haVersion = typeof message.ha_version === "string" ? message.ha_version : null;
        socket.send(JSON.stringify({ type: "auth", access_token: this.options.token }));
        return;
      case "auth_invalid":
        this.setStatus("auth_failed", "Home Assistant rejected the access token.");
        this.log("Home Assistant rejected the access token.");
        socket.close();
        return;
      case "auth_ok":
        this.haVersion = typeof message.ha_version === "string" ? message.ha_version : this.haVersion;
        this.retryMs = this.options.minRetryMs ?? 1_000;
        void this.afterAuth();
        return;
      case "result":
      case "pong": {
        // Home Assistant answers "ping" with {type: "pong"} rather than a result.
        const pending = this.pending.get(message.id as number);
        if (!pending) return;
        this.pending.delete(message.id as number);
        clearTimeout(pending.timer);
        if (message.type === "pong" || message.success) pending.resolve(message.result);
        else pending.reject(new Error(String((message.error as { message?: string } | undefined)?.message ?? "Command failed")));
        return;
      }
      case "event": {
        this.subscriptions.get(message.id as number)?.(message.event);
        return;
      }
      default:
        return;
    }
  }

  private command<T>(payload: Record<string, unknown>): Promise<T> {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Not connected"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Home Assistant didn't answer ${String(payload.type)}`));
      }, this.options.commandTimeoutMs ?? 20_000);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      socket.send(JSON.stringify({ id, ...payload }));
    });
  }

  private async subscribe(payload: Record<string, unknown>, onEvent: (event: unknown) => void): Promise<number> {
    const id = this.nextId;
    // Register first: events can follow the result immediately.
    this.subscriptions.set(id, onEvent);
    try {
      await this.command(payload);
    } catch (error) {
      this.subscriptions.delete(id);
      throw error;
    }
    return id;
  }

  private failPending(reason: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    }
    this.pending.clear();
  }

  private async afterAuth(): Promise<void> {
    try {
      await this.reload();
      for (const eventType of REGISTRY_EVENTS) {
        await this.subscribe({ type: "subscribe_events", event_type: eventType }, () => this.scheduleReload());
      }
      this.setStatus("connected");
      this.startPing();
      await this.subscribeEntities();
    } catch (error) {
      this.log(`Home Assistant setup failed: ${(error as Error).message}`);
      this.socket?.close();
    }
  }

  /** Loads every state and the entity, device and area registries. */
  private async reload(): Promise<void> {
    const [states, entities, devices, areas] = await Promise.all([
      this.command<HaState[]>({ type: "get_states" }),
      this.command<HaEntityEntry[]>({ type: "config/entity_registry/list" }).catch(() => undefined),
      this.command<HaDeviceEntry[]>({ type: "config/device_registry/list" }).catch(() => undefined),
      this.command<HaAreaEntry[]>({ type: "config/area_registry/list" }).catch(() => undefined),
    ]);
    const watched = new Set(this.watched);
    for (const id of [...this.states.keys()]) if (!watched.has(id)) this.states.delete(id);
    for (const state of states) {
      // Watched entities are kept current by the subscription; don't overwrite newer data.
      if (watched.has(state.entity_id) && this.states.has(state.entity_id)) continue;
      this.states.set(state.entity_id, {
        entity_id: state.entity_id,
        state: String(state.state),
        attributes: state.attributes ?? {},
        last_changed: typeof state.last_changed === "string" ? Date.parse(state.last_changed) : state.last_changed,
        last_updated: typeof state.last_updated === "string" ? Date.parse(state.last_updated) : state.last_updated,
      });
    }
    const registries: HaRegistries = {};
    if (entities) registries.entities = entities;
    if (devices) registries.devices = devices;
    if (areas) registries.areas = areas;
    this.registries = registries;
    this.emit("discovery");
  }

  /** Registry changes come in bursts (e.g. a new device): reload once things settle. */
  private scheduleReload(): void {
    if (this.reloadTimer) clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => {
      this.reloadTimer = null;
      this.reload().catch((error: Error) => this.log(`Reload failed: ${error.message}`));
    }, 2_000);
  }

  private async subscribeEntities(): Promise<void> {
    if (this.entitySubscription !== null) {
      const old = this.entitySubscription;
      this.entitySubscription = null;
      this.subscriptions.delete(old);
      await this.command({ type: "unsubscribe_events", subscription: old }).catch(() => undefined);
    }
    if (this.watched.length === 0) return;
    this.entitySubscription = await this.subscribe({ type: "subscribe_entities", entity_ids: this.watched }, (event) => {
      const changed = applyEntitiesEvent(this.states, event as EntitiesEvent);
      if (changed.length > 0) this.emit("states", changed);
    });
  }

  private startPing(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    const every = this.options.pingIntervalMs ?? 30_000;
    this.pingTimer = setInterval(() => {
      this.command({ type: "ping" }).catch(() => {
        this.log("Home Assistant stopped answering; reconnecting.");
        this.socket?.close();
      });
    }, every);
  }
}
