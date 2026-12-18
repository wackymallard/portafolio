import { randomBytes } from "node:crypto";
import {
  IMAGE_CHUNK_BYTES,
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
  type DeviceRole,
  type HandshakeContext,
  type HistoryPhoneMessage,
  type HandshakeServerMessage,
  type ImageMime,
  type PlanPhoneMessage,
  type RelayInfo,
  type SharedPlan,
} from "@homeradar/core";
import type { HistoryStore } from "./history";
import type { HomeModel } from "./home";
import type { PlanStore } from "./plans";
import type { BridgeStore } from "./store";

const random = (n: number) => new Uint8Array(randomBytes(n));

/** A picture arriving in pieces. */
interface Upload {
  hash: string;
  mime: ImageMime;
  bytes: number;
  total: number;
  parts: Buffer[];
}

/**
 * What the hub needs from a connection: a `ws` WebSocket for phones on the
 * home network, or a phone's virtual socket inside the relay connection.
 */
export interface ClientSocket {
  readonly OPEN: number;
  readonly readyState: number;
  /** Bytes queued but not sent yet. */
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
  on(event: "message", listener: (data: { toString(): string }, isBinary: boolean) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  on(event: "error", listener: (error: Error) => void): unknown;
}

interface Session {
  socket: ClientSocket;
  /** An address on the home network, or "the relay". */
  remote: string;
  role: DeviceRole;
  serverNonce: string;
  deviceId: string | null;
  channel: SecureChannel | null;
  authTimer: NodeJS.Timeout | null;
  upload: Upload | null;
  /** Pictures being sent to this phone, one after another. */
  outgoing: Promise<void>;
  queuedImages: number;
}

/** The `remote` of phones connected through the relay: the bridge never learns their address. */
export const RELAY_REMOTE = "the relay";

/** Pause sending a picture while this much is still waiting in the socket. */
const SEND_BUFFER_LIMIT = 1024 * 1024;
const MAX_QUEUED_IMAGES = 8;

export interface ClientHubOptions {
  bridgeName: string;
  version: string;
  log?: (message: string) => void;
  authTimeoutMs?: number;
  maxConnections?: number;
  /** Remote access, as phones should use it: told to each phone in hello. */
  relay?: () => RelayInfo | null;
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
    private readonly plans: PlanStore,
    private readonly history: HistoryStore | null,
    private readonly options: ClientHubOptions,
  ) {
    model.on("home", (home) => this.broadcast({ type: "home", home }));
    model.on("live", (live) => this.broadcast({ type: "live", live }));
  }

  /** Tells every phone about a new plan (or that it was cleared). */
  planChanged(plan: SharedPlan | null): void {
    this.broadcast({ type: "plan", plan });
  }

  /** Authenticated connections. */
  get liveCount(): number {
    return [...this.sessions].filter((s) => s.channel).length;
  }

  handle(socket: ClientSocket, remote: string): void {
    if (this.sessions.size >= (this.options.maxConnections ?? 32)) {
      socket.close(1013, "Too many connections");
      return;
    }
    const session: Session = {
      socket,
      remote,
      role: "phone",
      serverNonce: randomToken(random),
      deviceId: null,
      channel: null,
      authTimer: null,
      upload: null,
      outgoing: Promise.resolve(),
      queuedImages: 0,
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
      session.role = device.role ?? "phone";
      this.sendPlain(session, { type: "auth_ok", proof: computeProof(key, "server", ctx) });
      session.channel = new SecureChannel(deriveSessionKey(key, ctx), "s2c", random);
      const firstTime = device.pairedAt === null;
      await this.store.markSeen(device.id);
      this.options.log?.(`${firstTime ? "Paired" : "Connected"}: ${device.label} from ${session.remote}`);
      this.sendSealed(session, this.hello(session));
      this.sendSealed(session, { type: "home", home: this.model.home() });
      this.sendSealed(session, { type: "live", live: this.model.live() });
      this.sendSealed(session, { type: "plan", plan: this.plans.plan });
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
    if (!phoneMessage) return;
    if (phoneMessage.type === "ping") {
      if (session.deviceId) void this.store.markSeen(session.deviceId);
      this.sendSealed(session, { type: "pong", ts: phoneMessage.ts });
      return;
    }
    if (session.role === "screen" && (phoneMessage.type === "plan_put" || phoneMessage.type === "image_put" || phoneMessage.type === "history_clear")) {
      // Wall screens only look: changing the plan or deleting history needs a phone.
      if (phoneMessage.type === "plan_put") {
        this.sendSealed(session, { type: "plan_result", requestId: phoneMessage.requestId, ok: false, code: "invalid", message: "A wall screen can't change the plan." });
      } else {
        this.sendSealed(session, { type: "error", code: "read_only", message: "A wall screen can only show HomeRadar." });
      }
      return;
    }
    if (phoneMessage.type === "history_get" || phoneMessage.type === "history_clear") {
      await this.onHistoryMessage(session, phoneMessage);
      return;
    }
    await this.onPlanMessage(session, phoneMessage);
  }

  // --- activity history ------------------------------------------------------

  private async onHistoryMessage(session: Session, message: HistoryPhoneMessage): Promise<void> {
    const history = this.history;
    if (message.type === "history_get") {
      if (!history) {
        this.sendSealed(session, { type: "history", requestId: message.requestId, ok: false, message: "This bridge keeps no history." });
        return;
      }
      const { visits, truncated } = history.query(message.from, message.to);
      this.sendSealed(session, { type: "history", requestId: message.requestId, ok: true, keepDays: history.keepDays, now: Date.now(), visits, truncated });
      return;
    }
    if (!history) return;
    await history.clear();
    const label = (session.deviceId && this.store.findDevice(session.deviceId)?.label) || "A phone";
    this.options.log?.(`Activity history cleared by ${label}`);
    this.historyCleared();
  }

  private hello(session: Session): BridgeMessage {
    return {
      type: "hello",
      bridgeId: this.store.bridgeId,
      bridgeName: this.options.bridgeName,
      version: this.options.version,
      protocol: PROTOCOL_VERSION,
      features: this.history ? ["history"] : [],
      relay: this.options.relay?.() ?? null,
      role: session.role,
    };
  }

  /** Remote access was turned on or off: tell connected phones, so they save (or forget) the relay. */
  remoteChanged(): void {
    for (const session of this.sessions) if (session.channel) this.sendSealed(session, this.hello(session));
  }

  /** Phones connected through the relay (turning remote access off disconnects them). */
  closeRemote(): void {
    for (const session of this.sessions) if (session.remote === RELAY_REMOTE) this.drop(session);
  }

  /** Tells every phone the history was deleted, so screens showing it refresh. */
  historyCleared(): void {
    this.broadcast({ type: "history_cleared", at: Date.now() });
  }

  // --- the shared floor plan -------------------------------------------------

  private async onPlanMessage(session: Session, message: PlanPhoneMessage): Promise<void> {
    switch (message.type) {
      case "plan_put": {
        const label = (session.deviceId && this.store.findDevice(session.deviceId)?.label) || "A phone";
        const result = await this.plans.save(message.baseRevision, message.floors, label);
        const requestId = message.requestId;
        if (result.ok) {
          const { plan } = result;
          this.sendSealed(session, { type: "plan_result", requestId, ok: true, revision: plan.revision, updatedAt: plan.updatedAt, updatedBy: plan.updatedBy });
          this.options.log?.(`Floor plan saved by ${label} (revision ${plan.revision})`);
          this.broadcast({ type: "plan", plan });
        } else if (result.code === "conflict") {
          this.sendSealed(session, {
            type: "plan_result",
            requestId,
            ok: false,
            code: "conflict",
            message: "Someone else saved the plan first.",
            plan: result.plan,
          });
        } else {
          this.sendSealed(session, {
            type: "plan_result",
            requestId,
            ok: false,
            code: "missing_image",
            message: "Send the pictures first.",
            missing: result.missing,
          });
        }
        return;
      }
      case "image_put":
        return this.receiveImagePiece(session, message);
      case "image_get":
        if (session.queuedImages >= MAX_QUEUED_IMAGES) return;
        session.queuedImages += 1;
        session.outgoing = session.outgoing
          .then(() => this.sendImage(session, message.hash))
          .catch((error: Error) => this.options.log?.(`Couldn't send a picture: ${error.message}`))
          .finally(() => {
            session.queuedImages -= 1;
          });
        return;
    }
  }

  private async receiveImagePiece(session: Session, message: Extract<PlanPhoneMessage, { type: "image_put" }>): Promise<void> {
    const fail = (text: string) => {
      session.upload = null;
      this.sendSealed(session, { type: "image_failed", hash: message.hash, message: text });
    };
    if (message.index === 0) {
      session.upload = { hash: message.hash, mime: message.mime, bytes: message.bytes, total: message.total, parts: [] };
    }
    const upload = session.upload;
    if (
      !upload ||
      upload.hash !== message.hash ||
      upload.mime !== message.mime ||
      upload.bytes !== message.bytes ||
      upload.total !== message.total ||
      upload.parts.length !== message.index
    ) {
      return fail("The picture arrived out of order. Try again.");
    }
    const piece = Buffer.from(message.data, "base64url");
    const last = message.index === message.total - 1;
    const expected = last ? message.bytes - IMAGE_CHUNK_BYTES * (message.total - 1) : IMAGE_CHUNK_BYTES;
    if (piece.length !== expected) return fail("The picture arrived damaged. Try again.");
    upload.parts.push(piece);
    if (!last) return;
    session.upload = null;
    try {
      await this.plans.writeImage(message.hash, message.mime, new Uint8Array(Buffer.concat(upload.parts)));
    } catch (error) {
      return fail((error as Error).message);
    }
    this.sendSealed(session, { type: "image_stored", hash: message.hash });
  }

  private async sendImage(session: Session, hash: string): Promise<void> {
    const file = await this.plans.readImage(hash);
    if (!file) {
      this.sendSealed(session, { type: "image_missing", hash });
      return;
    }
    const total = Math.max(1, Math.ceil(file.bytes.length / IMAGE_CHUNK_BYTES));
    for (let index = 0; index < total; index += 1) {
      if (!this.sessions.has(session)) return;
      while (session.socket.bufferedAmount > SEND_BUFFER_LIMIT) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (!this.sessions.has(session)) return;
      }
      const piece = file.bytes.subarray(index * IMAGE_CHUNK_BYTES, (index + 1) * IMAGE_CHUNK_BYTES);
      this.sendSealed(session, {
        type: "image_data",
        hash,
        mime: file.mime,
        index,
        total,
        data: Buffer.from(piece.buffer, piece.byteOffset, piece.byteLength).toString("base64url"),
      });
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
    session.upload = null;
    this.sessions.delete(session);
  }
}
