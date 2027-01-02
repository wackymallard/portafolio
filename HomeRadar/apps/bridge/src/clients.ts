import { randomBytes } from "node:crypto";
import {
  IMAGE_CHUNK_BYTES,
  checkSetupProof,
  setupSealKey,
  type BridgeFeature,
  type SetupPhoneMessage,
  PAIR_APPROVAL_TTL_MS,
  PROTOCOL_VERSION,
  SecureChannel,
  SecureChannelError,
  computeProof,
  decodeDeviceKey,
  deriveSessionKey,
  newPairKeys,
  newPairNonce,
  pairCommitment,
  pairSealKey,
  pairingCode,
  parseFromPhone,
  randomToken,
  sealPairing,
  shownFrom,
  toPhoneMessage,
  verifyProof,
  type AuthFailReason,
  type BridgeMessage,
  type DeviceRole,
  type HandshakeContext,
  type HistoryPhoneMessage,
  type HandshakeServerMessage,
  type ImageMime,
  type PairBridgeMessage,
  type PairDeniedReason,
  type PairKeys,
  type PairPhoneMessage,
  type PairTranscript,
  type PairingInfo,
  type PlanPhoneMessage,
  type RelayInfo,
  type SharedPlan,
  type SubscriptionInfo,
  type SubscriptionReport,
} from "@homeradar/core";
import type { PairingDesk } from "./approvals";
import type { HistoryStore } from "./history";
import type { HomeModel } from "./home";
import type { PlanStore } from "./plans";
import type { BridgeSetup } from "./setup";
import type { BridgeStore } from "./store";
import type { Subscriptions } from "./subscription";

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

/** A phone asking to pair by approval (milestone 7), before it has a key. */
interface PairingSession {
  keys: PairKeys;
  phonePub: string;
  bridgeNonce: string;
  label: string;
  transcript: PairTranscript | null;
  requestId: string | null;
  /** It says it has the setup code, and will prove it. */
  setup: boolean;
}

interface Session {
  socket: ClientSocket;
  /** An address on the home network, or "the relay". */
  remote: string;
  role: DeviceRole;
  serverNonce: string;
  deviceId: string | null;
  channel: SecureChannel | null;
  /** Until authenticated: drops the connection if the next step doesn't come in time. */
  authTimer: NodeJS.Timeout | null;
  pairing: PairingSession | null;
  upload: Upload | null;
  /** Pictures being sent to this phone, one after another. */
  outgoing: Promise<void>;
  queuedImages: number;
  /** Its Set up screen is open; the text last sent to it, so only changes go out. */
  setupSent: string | null;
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
  /** The household's plan (milestone 8): told to phones in hello; phones report purchases to it. */
  subscriptions?: Subscriptions;
  /** Setting up from an owner's phone; only a standalone bridge has it. */
  setup?: BridgeSetup;
  /** Pairing by approval on the setup page. Without it, pair requests are turned away. */
  pairing?: {
    desk: PairingDesk;
    /** The bridge's addresses and port, as for a QR code. */
    hosts(): string[];
    port(): number;
  };
}

/**
 * Paired phones. A connection gets nothing but a challenge until it proves it
 * holds a paired device key; after that, every message is encrypted.
 */
export class ClientHub {
  private sessions = new Set<Session>();
  private setupTimer: NodeJS.Timeout | null = null;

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
      pairing: null,
      upload: null,
      outgoing: Promise.resolve(),
      queuedImages: 0,
      setupSent: null,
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
    if (this.setupTimer) clearInterval(this.setupTimer);
    this.setupTimer = null;
    for (const session of this.sessions) this.drop(session);
  }

  private async onMessage(session: Session, raw: string): Promise<void> {
    const message = parseFromPhone(raw);
    if (!message) return this.drop(session);

    if (!session.channel) {
      if (message.type === "pair_hello" || message.type === "pair_nonce" || message.type === "pair_setup") return this.onPairMessage(session, message);
      if (message.type !== "auth" || session.deviceId !== null || session.pairing) return this.drop(session);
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
    if (
      session.role === "screen" &&
      (phoneMessage.type === "plan_put" || phoneMessage.type === "image_put" || phoneMessage.type === "history_clear" || phoneMessage.type === "subscription_report")
    ) {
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
    if (phoneMessage.type === "setup_watch" || phoneMessage.type === "setup_do") {
      await this.onSetupMessage(session, phoneMessage);
      return;
    }
    if (phoneMessage.type === "subscription_report") {
      await this.onSubscriptionReport(phoneMessage);
      return;
    }
    await this.onPlanMessage(session, phoneMessage);
  }

  // --- pairing by approval (milestone 7) --------------------------------------

  /** Only a bridge that can be set up from a phone honours a setup code. */
  private get setupSecret(): string | null {
    return this.options.setup ? this.store.setupSecret : null;
  }

  private onPairMessage(session: Session, message: PairPhoneMessage): void | Promise<void> {
    const pairing = this.options.pairing;
    const deny = (reason: PairDeniedReason, text: string) => {
      this.sendPlain(session, { type: "pair_denied", reason, message: text });
      this.drop(session);
    };
    if (message.type === "pair_hello") {
      if (session.pairing || session.deviceId !== null) return this.drop(session);
      if (message.protocol !== PROTOCOL_VERSION) return deny("protocol", `This bridge speaks protocol ${PROTOCOL_VERSION}.`);
      // Through the relay anyone could knock; pairing stays on the home network.
      if (!pairing || session.remote === RELAY_REMOTE) return deny("not_here", "Pair on your home network.");
      const setup = message.setup === true;
      if (setup && !this.setupSecret) return deny("setup_code", "This setup code has been used.");
      if (!setup && pairing.desk.full) return deny("busy", "Too many pairing requests are waiting.");
      const keys = newPairKeys(random);
      const bridgeNonce = newPairNonce(random);
      session.pairing = { keys, phonePub: message.pub, bridgeNonce, label: message.label ?? "", transcript: null, requestId: null, setup };
      this.restartTimer(session, this.options.authTimeoutMs ?? 10_000, () => this.drop(session));
      this.sendPlain(session, { type: "pair_commit", pub: keys.pub, commit: pairCommitment(keys.pub, message.pub, bridgeNonce) });
      return;
    }
    const pending = session.pairing;
    if (!pending || !pairing) return this.drop(session);
    if (message.type === "pair_setup") {
      const secret = this.setupSecret;
      if (!pending.setup || !pending.transcript) return this.drop(session);
      pending.setup = false;
      if (!secret || !checkSetupProof(message.proof, secret, this.store.bridgeId, pending.transcript)) {
        return deny("setup_code", "This setup code doesn't work any more.");
      }
      return this.approvePairing(session, secret);
    }
    if (pending.transcript) return this.drop(session);
    if (!pending.setup && pairing.desk.full) return deny("busy", "Too many pairing requests are waiting.");
    pending.transcript = { phonePub: pending.phonePub, bridgePub: pending.keys.pub, phoneNonce: message.nonce, bridgeNonce: pending.bridgeNonce };
    if (pending.setup) {
      // Nothing to approve: the phone proves it has the setup code next.
      this.sendPlain(session, { type: "pair_reveal", nonce: pending.bridgeNonce });
      return;
    }
    const requestId = pairing.desk.add(
      { label: pending.label || "A phone", code: pairingCode(pending.transcript), remote: session.remote, createdAt: Date.now() },
      {
        approve: () => this.approvePairing(session),
        deny: (reason) => deny(reason, "The request was declined on the setup page."),
      },
    );
    pending.requestId = requestId;
    this.restartTimer(session, PAIR_APPROVAL_TTL_MS, () => {
      pairing.desk.remove(requestId);
      deny("expired", "Nobody approved the request in time.");
    });
    this.sendPlain(session, { type: "pair_reveal", nonce: pending.bridgeNonce });
    this.options.log?.(`Pairing request from ${session.remote}: approve it on the setup page`);
  }

  private async approvePairing(session: Session, setupSecret: string | null = null): Promise<void> {
    const pending = session.pairing;
    const pairing = this.options.pairing;
    if (!pending?.transcript || !pairing || !this.sessions.has(session)) return;
    const device = await this.store.createDevice(Date.now(), "phone", pending.label, setupSecret !== null);
    const relay = this.options.relay?.() ?? null;
    const info: PairingInfo = {
      bridgeId: this.store.bridgeId,
      bridgeName: this.options.bridgeName,
      hosts: pairing.hosts(),
      port: pairing.port(),
      deviceId: device.id,
      key: device.key,
      ...(relay ? { relay } : {}),
    };
    const sealKey = pairSealKey(pending.keys.secretKey, pending.phonePub, pending.transcript);
    const sealed = sealPairing(setupSecret ? setupSealKey(setupSecret, sealKey) : sealKey, info, random);
    this.sendPlain(session, { type: "pair_approved", ...sealed });
    this.options.log?.(`${setupSecret ? "Paired with the setup code" : "Pairing approved"}: ${device.label}`);
    // The phone hangs up and connects again with its new key; don't wait long.
    this.restartTimer(session, 5_000, () => this.drop(session));
  }

  private restartTimer(session: Session, ms: number, then: () => void): void {
    if (session.authTimer) clearTimeout(session.authTimer);
    session.authTimer = setTimeout(then, ms);
  }

  // --- setting up from an owner's phone ----------------------------------------

  /** Owners set the bridge up at home only: away from home a phone just looks. */
  private maySetUp(session: Session): boolean {
    return (
      this.options.setup !== undefined &&
      session.remote !== RELAY_REMOTE &&
      session.deviceId !== null &&
      this.store.findDevice(session.deviceId)?.owner === true
    );
  }

  private async onSetupMessage(session: Session, message: SetupPhoneMessage): Promise<void> {
    const setup = this.options.setup;
    const allowed = this.maySetUp(session);
    if (message.type === "setup_watch") {
      session.setupSent = message.on && allowed ? "" : null;
      this.sendSetup();
      return;
    }
    const { requestId, action } = message;
    if (!setup || !allowed) {
      this.sendSealed(session, { type: "setup_result", requestId, ok: false, message: "This phone can't change settings. Ask whoever set HomeRadar up." });
      return;
    }
    let problem = "";
    try {
      await setup.run(action);
    } catch (error) {
      problem = (error as Error).message;
    }
    // What changed first, so the screen is right by the time it hears it worked.
    this.sendSetup();
    this.sendSealed(session, { type: "setup_result", requestId, ok: problem === "", message: problem });
  }

  /** Sends open Set up screens what's new, and keeps doing so while there are any. */
  private sendSetup(): void {
    const setup = this.options.setup;
    const watching = [...this.sessions].filter((s) => s.setupSent !== null && s.channel);
    for (const session of watching) {
      if (!setup || !this.maySetUp(session)) {
        session.setupSent = null;
        continue;
      }
      const state = setup.state(session.deviceId);
      const text = JSON.stringify(state);
      if (text === session.setupSent) continue;
      session.setupSent = text;
      this.sendSealed(session, { type: "setup", setup: state });
    }
    if (watching.length > 0) this.setupTimer ??= setInterval(() => this.sendSetup(), 1_000);
    else if (this.setupTimer) {
      clearInterval(this.setupTimer);
      this.setupTimer = null;
    }
  }

  // --- activity history ------------------------------------------------------

  private async onHistoryMessage(session: Session, message: HistoryPhoneMessage): Promise<void> {
    const history = this.history;
    if (message.type === "history_get") {
      if (!history) {
        this.sendSealed(session, { type: "history", requestId: message.requestId, ok: false, message: "This bridge keeps no history." });
        return;
      }
      const now = Date.now();
      // Phones see only what the plan shows (the last 24 hours on Free, or after a plan ended).
      const state = this.options.subscriptions?.state();
      const from = state ? Math.max(message.from, shownFrom(state, now)) : message.from;
      const answer = from < message.to ? history.query(from, message.to) : { visits: [], truncated: false };
      const visits = answer.visits.map((v) => (v.start < from ? { ...v, start: from } : v));
      this.sendSealed(session, {
        type: "history",
        requestId: message.requestId,
        ok: true,
        keepDays: state?.shownDays ?? history.keepDays,
        now,
        visits,
        truncated: answer.truncated,
        ...(state ? { shownFrom: shownFrom(state, now) } : {}),
      });
      return;
    }
    if (!history) return;
    await history.clear();
    const label = (session.deviceId && this.store.findDevice(session.deviceId)?.label) || "A phone";
    this.options.log?.(`Activity history cleared by ${label}`);
    this.historyCleared();
  }

  /** A phone says what the store has for this bridge's account. */
  private async onSubscriptionReport(message: SubscriptionReport): Promise<void> {
    const subscriptions = this.options.subscriptions;
    // A report about another account (the phone was paired with another bridge) is no business of this one.
    if (!subscriptions || message.accountId !== this.store.accountId) return;
    await subscriptions.report({ tier: message.tier, expiresAt: message.expiresAt, renews: message.renews }, "phone");
  }

  /** The plan changed: tell everyone. */
  subscriptionChanged(subscription: SubscriptionInfo): void {
    this.broadcast({ type: "subscription", subscription });
  }

  private hello(session: Session): BridgeMessage {
    const subscription = this.options.subscriptions?.info();
    return {
      type: "hello",
      bridgeId: this.store.bridgeId,
      bridgeName: this.options.bridgeName,
      version: this.options.version,
      protocol: PROTOCOL_VERSION,
      features: [
        ...(this.history ? (["history"] satisfies BridgeFeature[]) : []),
        ...(this.options.setup ? (["direct"] satisfies BridgeFeature[]) : []),
        ...(this.maySetUp(session) ? (["setup"] satisfies BridgeFeature[]) : []),
      ],
      relay: this.options.relay?.() ?? null,
      role: session.role,
      ...(subscription ? { subscription } : {}),
    };
  }

  /** Remote access or the owners changed: tell connected phones what they can use now. */
  helloAgain(): void {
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

  private sendPlain(session: Session, message: HandshakeServerMessage | PairBridgeMessage): void {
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
    // A phone that hangs up while waiting leaves the setup page's list.
    if (session.pairing?.requestId) this.options.pairing?.desk.remove(session.pairing.requestId);
    session.pairing = null;
    session.channel = null;
    session.upload = null;
    this.sessions.delete(session);
  }
}
