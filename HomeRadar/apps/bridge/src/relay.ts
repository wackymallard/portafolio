import { EventEmitter } from "node:events";
import { relayHost, type RelayInfo } from "@homeradar/core";
import WebSocket from "ws";
import { RELAY_REMOTE, type ClientHub, type ClientSocket } from "./clients";
import type { BridgeStore } from "./store";

/**
 * Remote access (milestone 6). The bridge opens one connection out to your
 * relay (nothing on your network is opened up), and each phone that connects
 * to the relay from away arrives as a virtual socket handled exactly like a
 * phone on the home network: same handshake, same encryption. The relay only
 * ever sees the envelopes, never what's inside.
 */

export type RelayStatus =
  | { state: "off" }
  | { state: "connecting"; error: string | null }
  | { state: "connected"; since: number };

/** One phone's connection, carried inside the relay connection. */
class RelayedSocket extends EventEmitter implements ClientSocket {
  readonly OPEN = 1;
  readyState = 1;

  constructor(
    private readonly conn: string,
    private readonly client: RelayClient,
  ) {
    super();
  }

  get bufferedAmount(): number {
    return this.client.bufferedAmount;
  }

  send(data: string): void {
    if (this.readyState === this.OPEN) this.client.send({ t: "msg", c: this.conn, d: data });
  }

  close(): void {
    if (this.readyState !== this.OPEN) return;
    this.client.send({ t: "close", c: this.conn });
    this.ended();
  }

  terminate(): void {
    this.close();
  }

  deliver(text: string): void {
    if (this.readyState === this.OPEN) this.emit("message", text, false);
  }

  /** Gone: closed by either side, or the relay connection dropped. */
  ended(): void {
    if (this.readyState !== this.OPEN) return;
    this.readyState = 3;
    this.client.forget(this.conn);
    this.emit("close");
  }
}

export interface RelayClientOptions {
  url: string;
  relayId: string;
  token: string;
  hub: Pick<ClientHub, "handle">;
  log?: (message: string) => void;
  /** Keep-alive interval. Default 25 s. */
  pingMs?: number;
  /** Reconnect if the relay hasn't answered a keep-alive for this long. Default 70 s. */
  deadAfterMs?: number;
  maxRetryMs?: number;
  onStatus?: (status: RelayStatus) => void;
}

const CONN_ID = /^[0-9a-f]{12}$/;

/** The bridge's own connection to the relay, kept open while remote access is on. */
export class RelayClient {
  private ws: WebSocket | null = null;
  private conns = new Map<string, RelayedSocket>();
  private stopped = true;
  private attempt = 0;
  private retryTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private lastHeard = 0;
  private current: RelayStatus = { state: "off" };

  constructor(private readonly options: RelayClientOptions) {}

  get status(): RelayStatus {
    return this.current;
  }

  get bufferedAmount(): number {
    return this.ws?.bufferedAmount ?? 0;
  }

  /** Phones connected through the relay right now. */
  get phoneCount(): number {
    return this.conns.size;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.disconnected(ws);
    ws?.terminate();
    this.setStatus({ state: "off" });
  }

  send(envelope: { t: "msg"; c: string; d: string } | { t: "close"; c: string }): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(envelope));
  }

  forget(conn: string): void {
    this.conns.delete(conn);
  }

  private setStatus(status: RelayStatus): void {
    this.current = status;
    this.options.onStatus?.(status);
  }

  private connect(): void {
    if (this.stopped) return;
    const { url, relayId, token } = this.options;
    const lastError = this.current.state === "connecting" ? this.current.error : null;
    this.setStatus({ state: "connecting", error: lastError });
    const ws = new WebSocket(`${url.replace(/^http/, "ws")}/bridge/${relayId}`, {
      headers: { "x-homeradar-token": token },
      // An encrypted picture piece, wrapped in an envelope.
      maxPayload: 4_000_000,
      handshakeTimeout: 15_000,
    });
    this.ws = ws;
    let error: string | null = null;
    ws.on("open", () => {
      if (ws !== this.ws) return;
      this.attempt = 0;
      this.lastHeard = Date.now();
      this.setStatus({ state: "connected", since: Date.now() });
      this.options.log?.(`Remote access: connected to ${relayHost({ url, relayId })}`);
      this.pingTimer = setInterval(() => this.keepAlive(ws), this.options.pingMs ?? 25_000);
    });
    ws.on("message", (data, isBinary) => {
      if (ws !== this.ws || isBinary) return;
      this.lastHeard = Date.now();
      this.receive(data.toString());
    });
    ws.on("unexpected-response", (req, res) => {
      const code = res.statusCode ?? 0;
      error =
        code === 403
          ? "The relay says this relay ID belongs to another bridge."
          : code === 404
            ? "There's no HomeRadar relay at that address."
            : `The relay answered with error ${code}.`;
      req.destroy();
      this.disconnected(ws, error);
    });
    ws.on("error", (e: Error & { code?: string }) => {
      error ??= e.code === "ENOTFOUND" || e.code === "EAI_AGAIN" ? "Can't find the relay (no internet, or a mistyped address)." : `Can't reach the relay (${e.message}).`;
    });
    ws.on("close", () => this.disconnected(ws, error ?? "The connection to the relay closed."));
  }

  private keepAlive(ws: WebSocket): void {
    if (ws !== this.ws) return;
    if (Date.now() - this.lastHeard > (this.options.deadAfterMs ?? 70_000)) {
      ws.terminate();
      return;
    }
    if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }

  private receive(text: string): void {
    if (text === "pong") return;
    let envelope: { t?: unknown; c?: unknown; d?: unknown };
    try {
      envelope = JSON.parse(text) as typeof envelope;
    } catch {
      return;
    }
    if (typeof envelope.c !== "string" || !CONN_ID.test(envelope.c)) return;
    const conn = envelope.c;
    if (envelope.t === "open") {
      if (this.conns.has(conn)) return;
      const socket = new RelayedSocket(conn, this);
      this.conns.set(conn, socket);
      this.options.hub.handle(socket, RELAY_REMOTE);
    } else if (envelope.t === "msg" && typeof envelope.d === "string") {
      this.conns.get(conn)?.deliver(envelope.d);
    } else if (envelope.t === "close") {
      this.conns.get(conn)?.ended();
    }
  }

  private disconnected(ws: WebSocket | null, error?: string): void {
    if (!ws || ws !== this.ws) return;
    this.ws = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    for (const socket of [...this.conns.values()]) socket.ended();
    this.conns.clear();
    if (this.stopped) return;
    const wasConnected = this.current.state === "connected";
    if (wasConnected) this.options.log?.("Remote access: lost the relay connection, reconnecting");
    else if (error && this.attempt === 0) this.options.log?.(`Remote access: ${error}`);
    this.setStatus({ state: "connecting", error: error ?? null });
    const max = this.options.maxRetryMs ?? 60_000;
    const wait = wasConnected ? 1_000 : Math.min(max, 1_000 * 2 ** this.attempt) * (0.75 + Math.random() * 0.5);
    this.attempt += 1;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, wait);
  }
}

/** Remote access as set on the setup page: on or off, and with which relay. */
export class RemoteAccess {
  private client: RelayClient | null = null;

  constructor(
    private readonly store: BridgeStore,
    private readonly hub: Pick<ClientHub, "handle" | "remoteChanged" | "closeRemote">,
    private readonly log?: (message: string) => void,
    private readonly clientOptions: Partial<RelayClientOptions> = {},
  ) {}

  /** What phones are told in hello; null when remote access is off. */
  info(): RelayInfo | null {
    const remote = this.store.remote;
    return remote?.enabled ? { url: remote.url, relayId: remote.relayId } : null;
  }

  get status(): RelayStatus {
    return this.client?.status ?? { state: "off" };
  }

  get phoneCount(): number {
    return this.client?.phoneCount ?? 0;
  }

  /** Starts the relay connection if remote access was left on. */
  start(): void {
    const remote = this.store.remote;
    if (!remote?.enabled || this.client) return;
    this.client = new RelayClient({ ...this.clientOptions, url: remote.url, relayId: remote.relayId, token: remote.token, hub: this.hub, log: this.log });
    this.client.start();
  }

  async enable(url: string): Promise<void> {
    this.stopClient();
    await this.store.enableRemote(url);
    this.log?.(`Remote access turned on (relay ${relayHost({ url, relayId: "x" })})`);
    this.start();
    this.hub.remoteChanged();
  }

  async disable(): Promise<void> {
    this.stopClient();
    await this.store.disableRemote();
    this.log?.("Remote access turned off");
    this.hub.remoteChanged();
  }

  stop(): void {
    this.stopClient();
  }

  private stopClient(): void {
    this.client?.stop();
    this.client = null;
    this.hub.closeRemote();
  }
}
