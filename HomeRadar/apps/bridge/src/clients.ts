import { randomBytes } from "node:crypto";
import type { WebSocket } from "ws";
import {
  PROTOCOL_VERSION,
  SecureChannel,
  SecureChannelError,
  computeProof,
  decodeDeviceKey,
  deriveSessionKey,
  parseFromPhone,
  randomToken,
  toPhoneMessage,
  verifyProof,
  type AuthFailReason,
  type BridgeMessage,
  type HandshakeContext,
  type HandshakeServerMessage,
} from "@homeradar/core";
import type { HomeModel } from "./home";
import type { BridgeStore } from "./store";

const random = (n: number) => new Uint8Array(randomBytes(n));

interface Session {
  socket: WebSocket;
  remote: string;
  serverNonce: string;
  deviceId: string | null;
  channel: SecureChannel | null;
  authTimer: NodeJS.Timeout | null;
}

export interface ClientHubOptions {
  bridgeName: string;
  version: string;
  log?: (message: string) => void;
  authTimeoutMs?: number;
  maxConnections?: number;
}

/**
 * Paired phones. A connection gets nothing but a challenge until it proves it
 * holds a paired device key; after that, every message is encrypted.
 */
export class ClientHub {
  private sessions = new Set<Session>();

  constructor(
    private readonly store: BridgeStore,
    private readonly model: HomeModel,
    private readonly options: ClientHubOptions,
  ) {
    model.on("home", (home) => this.broadcast({ type: "home", home }));
    model.on("live", (live) => this.broadcast({ type: "live", live }));
  }

  /** Authenticated connections. */
  get liveCount(): number {
    return [...this.sessions].filter((s) => s.channel).length;
  }

  handle(socket: WebSocket, remote: string): void {
    if (this.sessions.size >= (this.options.maxConnections ?? 32)) {
      socket.close(1013, "Too many connections");
      return;
    }
    const session: Session = {
      socket,
      remote,
      serverNonce: randomToken(random),
      deviceId: null,
      channel: null,
      authTimer: null,
    };
    this.sessions.add(session);
    session.authTimer = setTimeout(() => this.reject(session, "timeout", "No authentication in time."), this.options.authTimeoutMs ?? 10_000);
    socket.on("message", (data, isBinary) => {
      if (isBinary) return this.drop(session);
      void this.onMessage(session, data.toString()).catch((error: Error) => {
        this.options.log?.(`Client error: ${error.message}`);
        this.drop(session);
      });
    });
    socket.on("close", () => this.forget(session));
    socket.on("error", () => this.forget(session));
    this.sendPlain(session, {
      type: "challenge",
      protocol: PROTOCOL_VERSION,
      bridgeId: this.store.bridgeId,
      nonce: session.serverNonce,
    });
  }

  /** Disconnects a phone straight away, e.g. when it is removed from the bridge. */
  closeDevice(deviceId: string): void {
    for (const session of this.sessions) if (session.deviceId === deviceId) this.drop(session);
  }

  closeAll(): void {
    for (const session of this.sessions) this.drop(session);
  }

  private async onMessage(session: Session, raw: string): Promise<void> {
    const message = parseFromPhone(raw);
    if (!message) return this.drop(session);

    if (!session.channel) {
      if (message.type !== "auth" || session.deviceId !== null) return this.drop(session);
      if (message.protocol !== PROTOCOL_VERSION) {
        return this.reject(session, "protocol", `This bridge speaks protocol ${PROTOCOL_VERSION}.`);
      }
      const device = this.store.findDevice(message.deviceId);
      if (!device) return this.reject(session, "unknown_device", "This phone isn't paired with this bridge.");
      const ctx: HandshakeContext = {
        bridgeId: this.store.bridgeId,
        deviceId: device.id,
        serverNonce: session.serverNonce,
        clientNonce: message.nonce,
      };
      const key = decodeDeviceKey(device.key);
      if (!verifyProof(key, "client", ctx, message.proof)) {
        return this.reject(session, "bad_proof", "This phone isn't paired with this bridge.");
      }
      if (session.authTimer) clearTimeout(session.authTimer);
      session.authTimer = null;
      session.deviceId = device.id;
      this.sendPlain(session, { type: "auth_ok", proof: computeProof(key, "server", ctx) });
      session.channel = new SecureChannel(deriveSessionKey(key, ctx), "s2c", random);
      const firstTime = device.pairedAt === null;
      await this.store.markSeen(device.id);
      this.options.log?.(`${firstTime ? "Paired" : "Connected"}: ${device.label} from ${session.remote}`);
      this.sendSealed(session, {
        type: "hello",
        bridgeId: this.store.bridgeId,
        bridgeName: this.options.bridgeName,
        version: this.options.version,
        protocol: PROTOCOL_VERSION,
      });
      this.sendSealed(session, { type: "home", home: this.model.home() });
      this.sendSealed(session, { type: "live", live: this.model.live() });
      return;
    }

    if (message.type !== "sealed") return this.drop(session);
    let body: unknown;
    try {
      body = session.channel.open(message);
    } catch (error) {
      if (error instanceof SecureChannelError) return this.drop(session);
      throw error;
    }
    const phoneMessage = toPhoneMessage(body);
    if (phoneMessage?.type === "ping") {
      if (session.deviceId) void this.store.markSeen(session.deviceId);
      this.sendSealed(session, { type: "pong", ts: phoneMessage.ts });
    }
  }

  private broadcast(message: BridgeMessage): void {
    for (const session of this.sessions) if (session.channel) this.sendSealed(session, message);
  }

  private sendPlain(session: Session, message: HandshakeServerMessage): void {
    if (session.socket.readyState === session.socket.OPEN) session.socket.send(JSON.stringify(message));
  }

  private sendSealed(session: Session, message: BridgeMessage): void {
    if (!session.channel || session.socket.readyState !== session.socket.OPEN) return;
    session.socket.send(session.channel.seal(message));
  }

  private reject(session: Session, reason: AuthFailReason, message: string): void {
    this.sendPlain(session, { type: "auth_failed", reason, message });
    this.drop(session);
  }

  private drop(session: Session): void {
    this.forget(session);
    try {
      session.socket.close();
    } catch {
      session.socket.terminate();
    }
  }

  private forget(session: Session): void {
    if (session.authTimer) clearTimeout(session.authTimer);
    session.authTimer = null;
    session.channel = null;
    this.sessions.delete(session);
  }
}
