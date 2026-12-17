import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";
import type { HaAreaEntry, HaDeviceEntry, HaEntityEntry } from "@homeradar/core";

/**
 * A stand-in for Home Assistant's WebSocket API, for tests and for trying the
 * bridge without a real Home Assistant. It speaks the parts the bridge uses:
 * auth, get_states, the three registry lists, subscribe_entities (compressed
 * format), subscribe_events, unsubscribe_events and ping.
 */

export interface FakeState {
  state: string;
  attributes?: Record<string, unknown>;
}

export interface FakeHomeAssistantOptions {
  token: string;
  states: Record<string, FakeState>;
  areas?: HaAreaEntry[];
  devices?: HaDeviceEntry[];
  entities?: HaEntityEntry[];
  port?: number;
  host?: string;
}

interface StoredState {
  s: string;
  a: Record<string, unknown>;
  lc: number;
  lu: number;
}

export interface FakeHomeAssistant {
  /** ws://…/api/websocket */
  url: string;
  port: number;
  setState(entityId: string, state: string, attributes?: Record<string, unknown>): void;
  removeEntity(entityId: string): void;
  /** Sends an entity_registry_updated event to subscribers. */
  fireRegistryUpdated(): void;
  /** Drops every client connection (to test reconnecting). */
  dropConnections(): void;
  connectionCount(): number;
  close(): Promise<void>;
}

export async function startFakeHomeAssistant(options: FakeHomeAssistantOptions): Promise<FakeHomeAssistant> {
  const now = () => Date.now() / 1000;
  const states = new Map<string, StoredState>();
  for (const [id, s] of Object.entries(options.states)) {
    const t = now();
    states.set(id, { s: s.state, a: s.attributes ?? {}, lc: t, lu: t });
  }
  const entitySubs = new Set<{ socket: WebSocket; id: number; filter: Set<string> | null }>();
  const eventSubs = new Set<{ socket: WebSocket; id: number; eventType: string }>();

  const server: Server = createServer((_req, res) => {
    res.writeHead(404).end();
  });
  const wss = new WebSocketServer({ server, path: "/api/websocket" });

  const send = (socket: WebSocket, message: unknown) => {
    if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
  };

  wss.on("connection", (socket) => {
    let authed = false;
    send(socket, { type: "auth_required", ha_version: "2026.12.0" });
    socket.on("message", (data) => {
      const msg = JSON.parse(data.toString()) as Record<string, unknown>;
      if (!authed) {
        if (msg.type === "auth" && msg.access_token === options.token) {
          authed = true;
          send(socket, { type: "auth_ok", ha_version: "2026.12.0" });
        } else {
          send(socket, { type: "auth_invalid", message: "Invalid access token" });
          socket.close();
        }
        return;
      }
      const id = msg.id as number;
      const ok = (result: unknown = null) => send(socket, { id, type: "result", success: true, result });
      switch (msg.type) {
        case "get_states":
          return ok(
            [...states].map(([entity_id, s]) => ({
              entity_id,
              state: s.s,
              attributes: s.a,
              last_changed: new Date(s.lc * 1000).toISOString(),
              last_updated: new Date(s.lu * 1000).toISOString(),
            })),
          );
        case "config/area_registry/list":
          return ok(options.areas ?? []);
        case "config/device_registry/list":
          return ok(options.devices ?? []);
        case "config/entity_registry/list":
          return ok(options.entities ?? []);
        case "ping":
          return send(socket, { id, type: "pong" });
        case "subscribe_events":
          eventSubs.add({ socket, id, eventType: String(msg.event_type) });
          return ok();
        case "unsubscribe_events":
          for (const sub of entitySubs) if (sub.socket === socket && sub.id === msg.subscription) entitySubs.delete(sub);
          for (const sub of eventSubs) if (sub.socket === socket && sub.id === msg.subscription) eventSubs.delete(sub);
          return ok();
        case "subscribe_entities": {
          const filter = Array.isArray(msg.entity_ids) ? new Set(msg.entity_ids as string[]) : null;
          entitySubs.add({ socket, id, filter });
          ok();
          const added: Record<string, unknown> = {};
          for (const [entityId, s] of states) {
            if (filter && !filter.has(entityId)) continue;
            added[entityId] = s.lu === s.lc ? { s: s.s, a: s.a, lc: s.lc } : { s: s.s, a: s.a, lc: s.lc, lu: s.lu };
          }
          return send(socket, { id, type: "event", event: { a: added } });
        }
        default:
          return send(socket, { id, type: "result", success: false, error: { code: "unknown_command", message: "Unknown command" } });
      }
    });
    socket.on("close", () => {
      for (const sub of entitySubs) if (sub.socket === socket) entitySubs.delete(sub);
      for (const sub of eventSubs) if (sub.socket === socket) eventSubs.delete(sub);
    });
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, options.host ?? "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;

  return {
    url: `ws://127.0.0.1:${port}/api/websocket`,
    port,
    setState(entityId, state, attributes) {
      const t = now();
      const previous = states.get(entityId);
      if (!previous) {
        const created: StoredState = { s: state, a: attributes ?? {}, lc: t, lu: t };
        states.set(entityId, created);
        for (const sub of entitySubs) {
          if (sub.filter && !sub.filter.has(entityId)) continue;
          send(sub.socket, { id: sub.id, type: "event", event: { a: { [entityId]: { s: state, a: created.a, lc: t } } } });
        }
        return;
      }
      const stateChanged = previous.s !== state;
      const next: StoredState = {
        s: state,
        a: attributes ? { ...previous.a, ...attributes } : previous.a,
        lc: stateChanged ? t : previous.lc,
        lu: t,
      };
      states.set(entityId, next);
      const plus: Record<string, unknown> = stateChanged ? { s: state, lc: t } : { lu: t };
      if (attributes) plus.a = attributes;
      for (const sub of entitySubs) {
        if (sub.filter && !sub.filter.has(entityId)) continue;
        send(sub.socket, { id: sub.id, type: "event", event: { c: { [entityId]: { "+": plus } } } });
      }
    },
    removeEntity(entityId) {
      states.delete(entityId);
      for (const sub of entitySubs) {
        if (sub.filter && !sub.filter.has(entityId)) continue;
        send(sub.socket, { id: sub.id, type: "event", event: { r: [entityId] } });
      }
    },
    fireRegistryUpdated() {
      for (const sub of eventSubs) {
        if (sub.eventType !== "entity_registry_updated") continue;
        send(sub.socket, { id: sub.id, type: "event", event: { event_type: "entity_registry_updated", data: { action: "create" } } });
      }
    },
    dropConnections() {
      for (const client of wss.clients) client.terminate();
    },
    connectionCount: () => wss.clients.size,
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of wss.clients) client.terminate();
        wss.close();
        server.close(() => resolve());
      }),
  };
}
