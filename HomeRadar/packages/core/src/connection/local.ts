import { buildLiveSnapshot, type PersonPlacement } from "../home/presence";
import type { BridgeHome, BridgeLive } from "../home/types";
import type { HistoryResult } from "../protocol/index";
import type { Snapshot, Track } from "../plan/presence";
import type { Floor, HomeConfig, Person } from "../plan/types";
import {
  BRIDGE_WS_PATH,
  PROTOCOL_VERSION,
  isPlanBridgeMessage,
  parseFromBridge,
  toBridgeMessage,
  type AuthMessage,
  type BridgeFeature,
  type PhoneMessage,
  type SetupAction,
  type SetupState,
  type SubscriptionReport,
} from "../protocol/index";
import type { RandomBytes } from "../secure/encoding";
import {
  SecureChannel,
  SecureChannelError,
  computeProof,
  deriveSessionKey,
  randomToken,
  verifyProof,
  type HandshakeContext,
} from "../secure/handshake";
import { decodeDeviceKey, relayHost, relaySocketUrl, type BridgeCredentials, type RelayInfo } from "../secure/pairing";
import type { SubscriptionInfo } from "../subscription/index";
import { BaseConnection, systemScheduler, type HistoryAnswer, type Scheduler } from "./base";

/**
 * An event handler property. Written as a method so TypeScript checks its
 * parameter loosely: the real WebSocket types (DOM, React Native, `ws`) each
 * use their own event classes.
 */
type Handler<E> = { bivariant(event: E): void }["bivariant"] | null;

/** The parts of the WebSocket API used here; browsers, React Native and the `ws` package all provide them. */
export interface WebSocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: Handler<unknown>;
  onmessage: Handler<{ data: unknown }>;
  onclose: Handler<unknown>;
  onerror: Handler<unknown>;
}

export type WebSocketFactory = (url: string) => WebSocketLike;

/**
 * - unreachable: no answer from any of the bridge's addresses (it will keep retrying)
 * - unpaired: the bridge doesn't know this phone any more (pair again; no retrying)
 * - protocol: the app and bridge versions don't match (update; no retrying)
 */
export type BridgeErrorCode = "unreachable" | "unpaired" | "protocol";

/** How the app reached the bridge: on the home network, or through the relay (remote access). */
export type BridgeRoute = "local" | "relay";

/** The relay closes a phone's socket with this code when the bridge isn't connected to it. */
export const RELAY_BRIDGE_OFFLINE = 4004;
/** The shared relay closes it with this when the bridge's plan doesn't include remote access (milestone 8). */
export const RELAY_PLAN_REQUIRED = 4402;

/** Everything the app shows about the bridge besides the map. */
export interface BridgeState {
  bridgeName: string;
  /** The address that answered, once connected (the relay's name when remote). */
  host: string | null;
  route: BridgeRoute | null;
  bridgeVersion: string | null;
  /** What the bridge can do beyond the basics (from hello); null until it says. */
  features: BridgeFeature[] | null;
  /** The bridge's plan (milestone 8, from hello); null until it says, or from an older bridge. */
  subscription: SubscriptionInfo | null;
  home: BridgeHome | null;
  live: BridgeLive | null;
  /** Per person: their Bermuda state and the room it matched, if any. */
  placements: Map<string, PersonPlacement>;
  errorCode: BridgeErrorCode | null;
  error: string | null;
  /** What the Set up screen shows, while it's open and this phone may use it. */
  setup: SetupState | null;
}

export interface LocalBridgeConnectionOptions {
  credentials: BridgeCredentials;
  floors: Floor[];
  houseName?: string;
  socketFactory: WebSocketFactory;
  random: RandomBytes;
  scheduler?: Scheduler;
  /** Time allowed to open the socket and finish the handshake. Default 6 s. */
  connectTimeoutMs?: number;
  /**
   * The same for each home address when a relay is known, so being away
   * doesn't keep you waiting long before the relay is tried. Default 3 s.
   */
  lanTimeoutMs?: number;
  /** The same through the relay (more hops). Default 10 s. */
  relayTimeoutMs?: number;
  /** While connected through the relay, check this often whether the bridge is reachable at home again. Default 60 s. */
  lanProbeMs?: number;
  /**
   * False when home addresses can't be used: a page served over https can't
   * open plain ws:// sockets, so it goes through the relay only.
   */
  allowLan?: boolean;
  pingIntervalMs?: number;
  /** Reconnect if nothing arrives for this long. Default 30 s (the bridge sends at least every 5 s). */
  staleAfterMs?: number;
  maxRetryDelayMs?: number;
  /** How long to wait for an answer to a history request. Default 10 s. */
  requestTimeoutMs?: number;
}

/** What came of a change asked for on the Set up screen; `message` says what went wrong. */
export interface SetupAnswer {
  ok: boolean;
  message: string;
}

const NOT_CONNECTED: SetupAnswer = { ok: false, message: "Not connected to the bridge right now. Try again in a moment." };

type Phase = "challenge" | "auth" | "live";

interface Route {
  kind: BridgeRoute;
  /** Shown as the bridge's address. */
  host: string;
  url: string;
}

/**
 * The bridge's fused dots (milestone 4), on the floors this phone knows. If
 * the phone's plan differs from the bridge's (edits not shared yet), anyone
 * the bridge put on a floor this phone doesn't have is placed by their
 * phone's room instead.
 */
function fusedSnapshot(live: BridgeLive, tracks: Track[], byRoom: Snapshot, floors: readonly Floor[]): Snapshot {
  const known = new Set(floors.map((f) => f.id));
  const shown = tracks.filter((t) => known.has(t.floorId));
  const placed = new Set(shown.map((t) => t.personId).filter((id): id is string => id !== null));
  const fallback = byRoom.tracks.filter((t) => t.personId !== null && !placed.has(t.personId) && tracks.some((f) => f.personId === t.personId));
  return { ts: live.ts, tracks: [...shown, ...fallback] };
}

/** The app's connection to a paired bridge on the home network. */
export class LocalBridgeConnection extends BaseConnection {
  readonly kind = "local" as const;

  private readonly scheduler: Scheduler;
  private readonly key: Uint8Array;
  private floors: Floor[];
  private socket: WebSocketLike | null = null;
  private phase: Phase = "challenge";
  private channel: SecureChannel | null = null;
  private ctx: HandshakeContext | null = null;
  private stopped = true;
  private credentials: BridgeCredentials;
  private routeQueue: Route[] = [];
  private currentRoute: Route | null = null;
  private lastGoodUrl: string | null = null;
  /** The relay said the bridge isn't connected to it, this round. */
  private relaySaidOffline = false;
  /** The relay said the bridge's plan doesn't include remote access, this round. */
  private relaySaidPlan = false;
  private probeTimer: unknown = null;
  private probeSocket: WebSocketLike | null = null;
  private probeIndex = 0;
  private retryAttempt = 0;
  private connectTimer: unknown = null;
  private retryTimer: unknown = null;
  private pingTimer: unknown = null;
  private lastMessageAt = 0;
  private state: BridgeState;
  private requestSeq = 0;
  private setupWatched = false;
  private pendingSetup = new Map<string, { resolve: (answer: SetupAnswer) => void; timer: unknown }>();
  private pending = new Map<string, { resolve: (answer: HistoryAnswer) => void; timer: unknown }>();
  /** Requests made just after connecting, waiting for the bridge's hello to say what it can do. */
  private helloWaiters = new Set<(arrived: boolean) => void>();

  constructor(private readonly options: LocalBridgeConnectionOptions) {
    super();
    this.scheduler = options.scheduler ?? systemScheduler;
    this.key = decodeDeviceKey(options.credentials.key);
    this.credentials = options.credentials;
    this.floors = options.floors;
    this.state = {
      bridgeName: options.credentials.bridgeName,
      host: null,
      route: null,
      bridgeVersion: null,
      features: null,
      subscription: null,
      home: null,
      live: null,
      placements: new Map(),
      errorCode: null,
      error: null,
      setup: null,
    };
  }

  get bridge(): BridgeState {
    return this.state;
  }

  async connect(): Promise<void> {
    if (!this.stopped) return;
    this.stopped = false;
    this.retryAttempt = 0;
    this.setStatus("connecting");
    this.emitConfig();
    this.startRound();
  }

  disconnect(): void {
    this.stopped = true;
    this.clearTimer("retryTimer");
    this.dropSocket();
    this.setStatus("idle");
  }

  /** The bridge this connection is paired with. */
  get bridgeId(): string {
    return this.options.credentials.bridgeId;
  }

  /** Sends an encrypted message to the bridge; false when not connected. */
  send(message: PhoneMessage): boolean {
    const socket = this.socket;
    if (!socket || !this.channel || this.phase !== "live") return false;
    try {
      socket.send(this.channel.seal(message));
      return true;
    } catch {
      this.socketEnded(socket);
      return false;
    }
  }

  /** Room visits that overlap [from, to), from the bridge's history. */
  history(from: number, to: number): Promise<HistoryAnswer> {
    if (this.phase !== "live" || !this.channel) return Promise.resolve({ ok: false, reason: "offline" });
    if (this.state.features === null) {
      // Just connected: the bridge's hello, which says whether it keeps history, is on its way.
      return this.helloArrived().then((arrived): Promise<HistoryAnswer> | HistoryAnswer => {
        if (arrived || this.phase !== "live" || !this.channel) return this.history(from, to);
        return { ok: false, reason: "timeout" };
      });
    }
    if (!this.state.features.includes("history")) return Promise.resolve({ ok: false, reason: "unsupported" });
    const requestId = `h${++this.requestSeq}`;
    return new Promise((resolve) => {
      const timer = this.scheduler.setTimeout(() => this.settle(requestId, { ok: false, reason: "timeout" }), this.options.requestTimeoutMs ?? 10_000);
      this.pending.set(requestId, { resolve, timer });
      if (!this.send({ type: "history_get", requestId, from, to })) this.settle(requestId, { ok: false, reason: "offline" });
    });
  }

  /** True once this connection's hello arrives; false if the connection drops or it takes too long. */
  private helloArrived(): Promise<boolean> {
    return new Promise((resolve) => {
      const done = (arrived: boolean) => {
        this.helloWaiters.delete(done);
        this.scheduler.clearTimeout(timer);
        resolve(arrived);
      };
      const timer = this.scheduler.setTimeout(() => done(false), this.options.requestTimeoutMs ?? 10_000);
      this.helloWaiters.add(done);
    });
  }

  private helloSettled(arrived: boolean): void {
    for (const done of [...this.helloWaiters]) done(arrived);
  }

  /** Tells the bridge what the app store says about its account (milestone 8). False if it couldn't be sent. */
  reportSubscription(report: Omit<SubscriptionReport, "type">): boolean {
    if (!this.state.subscription) return false;
    return this.send({ type: "subscription_report", ...report });
  }

  /** The Set up screen opened or closed: while it's open, the bridge says what it sees. */
  watchSetup(on: boolean): void {
    this.setupWatched = on;
    if (on) this.askForSetup();
    else {
      this.send({ type: "setup_watch", on: false });
      this.state = { ...this.state, setup: null };
    }
  }

  private askForSetup(): void {
    if (this.setupWatched && this.state.features?.includes("setup")) this.send({ type: "setup_watch", on: true });
  }

  /** Changes something on the bridge, from an owner's phone. */
  setup(action: SetupAction): Promise<SetupAnswer> {
    const requestId = `s${++this.requestSeq}`;
    return new Promise((resolve) => {
      // Adding a box waits for the box itself to answer.
      const timer = this.scheduler.setTimeout(() => this.settleSetup(requestId, { ok: false, message: "The bridge didn't answer. Try again." }), 30_000);
      this.pendingSetup.set(requestId, { resolve, timer });
      if (!this.send({ type: "setup_do", requestId, action })) this.settleSetup(requestId, NOT_CONNECTED);
    });
  }

  private settleSetup(requestId: string, answer: SetupAnswer): void {
    const request = this.pendingSetup.get(requestId);
    if (!request) return;
    this.pendingSetup.delete(requestId);
    this.scheduler.clearTimeout(request.timer);
    request.resolve(answer);
  }

  /** Asks the bridge to delete all history. */
  clearHistory(): boolean {
    if (!this.state.features?.includes("history")) return false;
    return this.send({ type: "history_clear" });
  }

  private settle(requestId: string, answer: HistoryAnswer): void {
    const request = this.pending.get(requestId);
    if (!request) return;
    this.pending.delete(requestId);
    this.scheduler.clearTimeout(request.timer);
    request.resolve(answer);
  }

  private handleHistory(result: HistoryResult): void {
    this.settle(
      result.requestId,
      result.ok
        ? {
            ok: true,
            visits: result.visits,
            keepDays: result.keepDays,
            now: result.now,
            truncated: result.truncated,
            ...(result.shownFrom !== undefined ? { shownFrom: result.shownFrom } : {}),
          }
        : { ok: false, reason: "failed", message: result.message },
    );
  }

  /** The plan changed in the editor: redraw without reconnecting. */
  setFloors(floors: Floor[]): void {
    this.floors = floors;
    this.emitConfig();
    if (this.state.live) this.handleLive(this.state.live);
  }

  // --- connection rounds ---------------------------------------------------

  /** The bridge's home addresses, then the relay if remote access is on. */
  private routes(): Route[] {
    const { hosts, port, relay } = this.credentials;
    const list: Route[] =
      this.options.allowLan === false ? [] : hosts.map((host) => ({ kind: "local", host, url: `ws://${host}:${port}${BRIDGE_WS_PATH}` }));
    if (relay) list.push({ kind: "relay", host: relayHost(relay), url: relaySocketUrl(relay) });
    return list;
  }

  /** Tries each way to the bridge once, starting with the one that worked last. */
  private startRound(): void {
    const routes = this.routes();
    const last = routes.find((r) => r.url === this.lastGoodUrl);
    this.routeQueue = last ? [last, ...routes.filter((r) => r !== last)] : routes;
    this.relaySaidOffline = false;
    this.relaySaidPlan = false;
    this.tryNextRoute();
  }

  private unreachableMessage(): string {
    if (this.relaySaidPlan) {
      return this.options.allowLan === false
        ? "Away from home, HomeRadar needs a Plus or Pro plan for this bridge. A phone paired with it can buy one: Plans, on the start screen."
        : "Can't reach the bridge at home, and away from home HomeRadar needs a Plus or Pro plan (Plans, on the start screen).";
    }
    if (this.options.allowLan === false) {
      return this.relaySaidOffline
        ? "Your bridge isn't connected to the relay right now. Is it running, with remote access on?"
        : "Can't reach the relay. Check this device's internet connection.";
    }
    if (!this.credentials.relay) return "Can't reach the bridge. Is it running, and is this phone on the same Wi-Fi?";
    if (this.relaySaidOffline) return "Can't reach the bridge at home, and it isn't connected to the relay right now.";
    return "Can't reach the bridge at home or through the relay.";
  }

  private tryNextRoute(): void {
    if (this.stopped) return;
    const route = this.routeQueue.shift();
    if (route === undefined) {
      this.fail("unreachable", this.unreachableMessage(), true);
      return;
    }
    this.currentRoute = route;
    this.phase = "challenge";
    this.channel = null;
    this.ctx = null;
    let socket: WebSocketLike;
    try {
      socket = this.options.socketFactory(route.url);
    } catch {
      this.tryNextRoute();
      return;
    }
    this.socket = socket;
    const timeout =
      route.kind === "relay"
        ? (this.options.relayTimeoutMs ?? 10_000)
        : this.credentials.relay
          ? (this.options.lanTimeoutMs ?? 3_000)
          : (this.options.connectTimeoutMs ?? 6_000);
    this.connectTimer = this.scheduler.setTimeout(() => this.socketEnded(socket), timeout);
    socket.onmessage = (event) => {
      if (socket === this.socket) this.handleRaw(event.data);
    };
    socket.onclose = (event) => {
      const code = (event as { code?: unknown } | null)?.code;
      if (route.kind === "relay" && code === RELAY_BRIDGE_OFFLINE) this.relaySaidOffline = true;
      if (route.kind === "relay" && code === RELAY_PLAN_REQUIRED) this.relaySaidPlan = true;
      this.socketEnded(socket);
    };
    socket.onerror = () => this.socketEnded(socket);
  }

  // --- coming home while connected through the relay --------------------------

  private startLanProbe(): void {
    this.stopLanProbe();
    if (this.currentRoute?.kind !== "relay" || this.options.allowLan === false || this.credentials.hosts.length === 0) return;
    this.probeTimer = this.scheduler.setInterval(() => this.probeLan(), this.options.lanProbeMs ?? 60_000);
  }

  private stopLanProbe(): void {
    if (this.probeTimer !== null) this.scheduler.clearInterval(this.probeTimer);
    this.probeTimer = null;
    this.endProbe();
  }

  private endProbe(): void {
    const socket = this.probeSocket;
    this.probeSocket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    try {
      socket.close();
    } catch {
      // Already closed.
    }
  }

  /** Knocks on one home address; if this bridge answers, reconnects there. */
  private probeLan(): void {
    if (this.probeSocket || this.stopped) return;
    const local = this.routes().filter((r) => r.kind === "local");
    const route = local[this.probeIndex++ % local.length];
    if (!route) return;
    let socket: WebSocketLike;
    try {
      socket = this.options.socketFactory(route.url);
    } catch {
      return;
    }
    this.probeSocket = socket;
    const timer = this.scheduler.setTimeout(() => finish(false), this.options.lanTimeoutMs ?? 3_000);
    const finish = (home: boolean) => {
      this.scheduler.clearTimeout(timer);
      if (socket !== this.probeSocket) return;
      this.endProbe();
      if (!home || this.currentRoute?.kind !== "relay" || !this.socket) return;
      // Home again: switch to the direct connection (faster, and spares the relay).
      this.lastGoodUrl = route.url;
      this.stopLanProbe();
      this.dropSocket();
      this.setStatus("connecting");
      this.retryAttempt = 0;
      this.startRound();
    };
    socket.onmessage = (event) => {
      const message = parseFromBridge(event.data);
      finish(message?.type === "challenge" && message.bridgeId === this.credentials.bridgeId);
    };
    socket.onclose = () => finish(false);
    socket.onerror = () => finish(false);
  }

  /** The socket closed, failed or timed out. */
  private socketEnded(socket: WebSocketLike): void {
    if (socket !== this.socket) return;
    const wasLive = this.phase === "live";
    this.dropSocket();
    if (this.stopped) return;
    if (wasLive) {
      // A working connection dropped (Wi-Fi change, bridge restart): start over.
      this.setStatus("connecting");
      this.retryAttempt = 0;
      this.scheduleRetry(500);
    } else {
      this.tryNextRoute();
    }
  }

  private dropSocket(): void {
    this.clearTimer("connectTimer");
    this.clearTimer("pingTimer");
    this.stopLanProbe();
    for (const requestId of [...this.pending.keys()]) this.settle(requestId, { ok: false, reason: "offline" });
    for (const requestId of [...this.pendingSetup.keys()]) this.settleSetup(requestId, NOT_CONNECTED);
    this.helloSettled(false);
    const socket = this.socket;
    this.socket = null;
    this.channel = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
  }

  private scheduleRetry(delay?: number): void {
    this.clearTimer("retryTimer");
    const max = this.options.maxRetryDelayMs ?? 30_000;
    const wait = delay ?? Math.min(max, 1_000 * 2 ** this.retryAttempt);
    this.retryAttempt += 1;
    this.retryTimer = this.scheduler.setTimeout(() => {
      this.retryTimer = null;
      this.startRound();
    }, wait);
  }

  /** Reports an error; `retry` keeps trying in the background. */
  private fail(code: "unreachable" | "unpaired" | "protocol", message: string, retry: boolean): void {
    this.dropSocket();
    this.state = { ...this.state, errorCode: code, error: message, host: null, route: null };
    if (!retry) {
      // No more data is coming: don't leave the last positions on screen as if they were current.
      this.state = { ...this.state, live: null, placements: new Map() };
      this.emit({ type: "snapshot", snapshot: { ts: this.scheduler.now(), tracks: [] } });
    }
    this.setStatus("error", message, code);
    this.emit({ type: "bridge", bridge: this.state });
    if (retry && !this.stopped) this.scheduleRetry();
    else this.stopped = true;
  }

  // --- messages --------------------------------------------------------------

  private handleRaw(data: unknown): void {
    this.lastMessageAt = this.scheduler.now();
    const message = parseFromBridge(data);
    const socket = this.socket!;
    if (!message) {
      this.socketEnded(socket);
      return;
    }
    if (this.phase === "challenge") {
      if (message.type !== "challenge") return this.socketEnded(socket);
      if (message.protocol !== PROTOCOL_VERSION) {
        return this.fail("protocol", "The bridge and this app are different versions. Update both.", false);
      }
      if (message.bridgeId !== this.credentials.bridgeId) {
        // Another HomeRadar bridge answered at this address: try the next one.
        return this.socketEnded(socket);
      }
      const { credentials } = this;
      const { random } = this.options;
      this.ctx = {
        bridgeId: credentials.bridgeId,
        deviceId: credentials.deviceId,
        serverNonce: message.nonce,
        clientNonce: randomToken(random),
      };
      const auth: AuthMessage = {
        type: "auth",
        protocol: PROTOCOL_VERSION,
        deviceId: credentials.deviceId,
        nonce: this.ctx.clientNonce,
        proof: computeProof(this.key, "client", this.ctx),
      };
      this.phase = "auth";
      socket.send(JSON.stringify(auth));
      return;
    }
    if (this.phase === "auth") {
      if (message.type === "auth_failed") {
        if (message.reason === "unknown_device" || message.reason === "bad_proof") {
          return this.fail("unpaired", "This phone was removed from the bridge. Pair it again.", false);
        }
        if (message.reason === "protocol") {
          return this.fail("protocol", "The bridge and this app are different versions. Update both.", false);
        }
        return this.socketEnded(socket);
      }
      if (message.type !== "auth_ok" || !this.ctx || !verifyProof(this.key, "server", this.ctx, message.proof)) {
        // Whatever answered doesn't hold this phone's key: not our bridge.
        return this.socketEnded(socket);
      }
      this.channel = new SecureChannel(deriveSessionKey(this.key, this.ctx), "c2s", this.options.random);
      this.phase = "live";
      this.retryAttempt = 0;
      this.lastGoodUrl = this.currentRoute?.url ?? null;
      this.clearTimer("connectTimer");
      this.clearTimer("retryTimer");
      this.startPing();
      this.startLanProbe();
      this.state = {
        ...this.state,
        host: this.currentRoute?.host ?? null,
        route: this.currentRoute?.kind ?? null,
        // Until this bridge's hello says what it can do.
        features: null,
        setup: null,
        errorCode: null,
        error: null,
      };
      this.setStatus("live");
      this.emit({ type: "bridge", bridge: this.state });
      return;
    }
    // Live: only sealed frames from here on.
    if (message.type !== "sealed" || !this.channel) return this.socketEnded(socket);
    let body: unknown;
    try {
      body = this.channel.open(message);
    } catch (error) {
      if (error instanceof SecureChannelError) return this.socketEnded(socket);
      throw error;
    }
    const msg = toBridgeMessage(body);
    if (!msg) return;
    if (isPlanBridgeMessage(msg)) {
      this.emit({ type: "plan", message: msg });
      return;
    }
    switch (msg.type) {
      case "hello":
        this.state = {
          ...this.state,
          bridgeName: msg.bridgeName,
          bridgeVersion: msg.version,
          features: msg.features ?? [],
          subscription: msg.subscription ?? null,
        };
        if (msg.relay !== undefined) this.updateRelay(msg.relay);
        this.emit({ type: "bridge", bridge: this.state });
        this.helloSettled(true);
        this.askForSetup();
        break;
      case "history":
        this.handleHistory(msg);
        break;
      case "setup":
        if (!this.setupWatched) break;
        this.state = { ...this.state, setup: msg.setup };
        this.emit({ type: "bridge", bridge: this.state });
        break;
      case "setup_result":
        this.settleSetup(msg.requestId, { ok: msg.ok, message: msg.message });
        break;
      case "history_cleared":
        this.emit({ type: "history_cleared" });
        break;
      case "subscription":
        this.state = { ...this.state, subscription: msg.subscription };
        this.emit({ type: "bridge", bridge: this.state });
        break;
      case "home":
        this.state = { ...this.state, home: msg.home };
        this.emitConfig();
        if (this.state.live) this.handleLive(this.state.live);
        else this.emit({ type: "bridge", bridge: this.state });
        break;
      case "live":
        this.handleLive(msg.live);
        break;
      case "pong":
      case "error":
        break;
    }
  }

  /** Keeps the relay the bridge announced, and tells the app to save it with the pairing. */
  private updateRelay(relay: RelayInfo | null): void {
    const before = this.credentials.relay ?? null;
    if (before?.url === relay?.url && before?.relayId === relay?.relayId) return;
    const { relay: _old, ...rest } = this.credentials;
    this.credentials = relay ? { ...rest, relay } : rest;
    this.emit({ type: "relay", relay });
  }

  /**
   * The bridge was seen on the Wi-Fi at `host` (Bonjour, milestone 7), for
   * instance after the router gave it a new address. A new address goes
   * first; a connection waiting to retry tries it now, and one going through
   * the relay checks whether it can come home. Returns the updated pairing to
   * save when the addresses changed, otherwise null.
   *
   * Anyone on the Wi-Fi could advertise this bridge's id, so this only
   * changes where the phone knocks: a device without the key can't finish
   * the handshake, and the old addresses stay on the list.
   */
  foundAt(host: string): BridgeCredentials | null {
    if (this.options.allowLan === false || host.length === 0 || host.length > 253) return null;
    const known = this.credentials.hosts.includes(host);
    let updated: BridgeCredentials | null = null;
    if (!known) {
      updated = { ...this.credentials, hosts: [host, ...this.credentials.hosts].slice(0, 4) };
      this.credentials = updated;
      this.probeIndex = 0;
    }
    if (this.stopped) return updated;
    if (this.retryTimer !== null) {
      this.clearTimer("retryTimer");
      this.startRound();
    } else if (this.currentRoute?.kind === "relay" && !known) {
      this.probeLan();
    }
    return updated;
  }

  /** The pairing as it stands now (the relay may have changed since connecting). */
  get currentCredentials(): BridgeCredentials {
    return this.credentials;
  }

  private handleLive(live: BridgeLive): void {
    const people = this.state.home?.people ?? [];
    const { snapshot: byRoom, placements } = buildLiveSnapshot(this.floors, people, live);
    this.state = { ...this.state, live, placements };
    this.emit({ type: "snapshot", snapshot: live.tracks ? fusedSnapshot(live, live.tracks, byRoom, this.floors) : byRoom });
    this.emit({ type: "bridge", bridge: this.state });
  }

  private emitConfig(): void {
    const people: Person[] = (this.state.home?.people ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      initial: p.initial,
      color: p.color,
      phoneAreaEntity: p.phoneAreaEntity,
    }));
    const config: HomeConfig = {
      version: 1,
      name: this.options.houseName ?? "My house",
      floors: this.floors,
      people,
    };
    this.emit({ type: "config", config });
  }

  private startPing(): void {
    const interval = this.options.pingIntervalMs ?? 10_000;
    const staleAfter = this.options.staleAfterMs ?? 30_000;
    this.pingTimer = this.scheduler.setInterval(() => {
      const socket = this.socket;
      if (!socket || !this.channel) return;
      if (this.scheduler.now() - this.lastMessageAt > staleAfter) {
        this.socketEnded(socket);
        return;
      }
      try {
        socket.send(this.channel.seal({ type: "ping", ts: this.scheduler.now() }));
      } catch {
        this.socketEnded(socket);
      }
    }, interval);
  }

  private clearTimer(name: "connectTimer" | "retryTimer" | "pingTimer"): void {
    const handle = this[name];
    if (handle === null) return;
    if (name === "pingTimer") this.scheduler.clearInterval(handle);
    else this.scheduler.clearTimeout(handle);
    this[name] = null;
  }
}
