import { BRIDGE_WS_PATH, PROTOCOL_VERSION } from "../protocol/index";
import {
  PAIR_APPROVAL_TTL_MS,
  checkPairCommitment,
  newPairKeys,
  newPairNonce,
  openPairing,
  pairSealKey,
  pairingCode,
  parsePairBridgeMessage,
  withHostFirst,
  type PairDeniedReason,
  type PairTranscript,
} from "../secure/approval";
import type { RandomBytes } from "../secure/encoding";
import type { PairingInfo } from "../secure/pairing";
import { setupProof, setupSealKey, type SetupCode } from "../secure/setupCode";
import { systemScheduler, type Scheduler } from "./base";
import type { WebSocketFactory, WebSocketLike } from "./local";

/**
 * Asks a bridge found on the home network to pair this phone (milestone 7).
 * See secure/approval.ts for the exchange; this is the phone's half.
 */

export type PairRequestErrorCode =
  | "unreachable"
  | "tampered"
  | "cancelled"
  | PairDeniedReason;

export class PairRequestError extends Error {
  constructor(
    readonly code: PairRequestErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PairRequestError";
  }
}

export interface PairRequestOptions {
  host: string;
  port: number;
  socketFactory: WebSocketFactory;
  random: RandomBytes;
  /** What this phone is called on the setup page, e.g. "iPhone". */
  label?: string;
  /** Called once the code is known: show it so it can be compared with the setup page. */
  onCode?(code: string): void;
  /** The bridge's setup code: pairs at once, as an owner, with nothing to compare. */
  setup?: SetupCode;
  /** Time to open the socket and get the code. Default 8 s. */
  connectTimeoutMs?: number;
  /** Time to wait for Approve. Default the bridge's own limit plus a little. */
  approvalTimeoutMs?: number;
  scheduler?: Scheduler;
}

export interface PairRequest {
  result: Promise<PairingInfo>;
  cancel(): void;
}

const MESSAGES: Record<PairRequestErrorCode, string> = {
  unreachable: "Couldn't reach the bridge at that address. Check the phone is on the same Wi-Fi as the bridge.",
  tampered: "Something on the network changed the pairing messages, so this phone stopped. Try again, or pair with the QR code on the setup page.",
  cancelled: "Pairing was cancelled.",
  denied: "The request was declined on the setup page.",
  expired: "Nobody approved the request in time. Try again, and approve it on the bridge's setup page.",
  busy: "The bridge has too many pairing requests waiting. Approve or decline them on the setup page, then try again.",
  not_here: "Pairing only works on your home network.",
  setup_code: "This setup code has been used already. Ask whoever set HomeRadar up to let this phone in: choose Pair with bridge, and they approve it.",
  protocol: "This version of the app and the bridge don't match. Update both, then try again.",
};

const OLDER_BRIDGE =
  "This bridge can't pair this way yet. Update it, or pair with the QR code on its setup page (Pair with a QR code).";

export function pairRequestMessage(code: PairRequestErrorCode): string {
  return MESSAGES[code];
}

export function requestPairing(options: PairRequestOptions): PairRequest {
  let socket: WebSocketLike | null = null;
  const scheduler = options.scheduler ?? systemScheduler;
  let timer: unknown = null;
  let settle: ((error: PairRequestError | null, info?: PairingInfo) => void) | null = null;

  const result = new Promise<PairingInfo>((resolve, reject) => {
    let done = false;
    settle = (error, info) => {
      if (done) return;
      done = true;
      if (timer !== null) scheduler.clearTimeout(timer);
      if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
        try {
          socket.close(1000);
        } catch {
          // already closed
        }
      }
      if (error) reject(error);
      else resolve(info!);
    };
    const fail = (code: PairRequestErrorCode, message = MESSAGES[code]) => settle?.(new PairRequestError(code, message));

    const host = options.host.includes(":") && !options.host.startsWith("[") ? `[${options.host}]` : options.host;
    const keys = newPairKeys(options.random);
    const phoneNonce = newPairNonce(options.random);
    let bridgePub: string | null = null;
    let commit: string | null = null;
    let codeShown = false;
    // A HomeRadar bridge answered (it sent its challenge).
    let greeted = false;
    let transcript: PairTranscript | null = null;

    timer = scheduler.setTimeout(() => fail("unreachable"), options.connectTimeoutMs ?? 8_000);
    try {
      socket = options.socketFactory(`ws://${host}:${options.port}${BRIDGE_WS_PATH}`);
    } catch {
      fail("unreachable");
      return;
    }
    const send = (message: unknown) => socket?.send(JSON.stringify(message));

    socket.onopen = () => {
      send({ type: "pair_hello", protocol: PROTOCOL_VERSION, pub: keys.pub, ...(options.label ? { label: options.label } : {}), ...(options.setup ? { setup: true } : {}) });
    };
    socket.onerror = () => {
      if (!codeShown && !greeted) fail("unreachable");
    };
    socket.onclose = () => {
      if (codeShown) return fail("expired", "The bridge closed the connection before the request was approved.");
      // A bridge from before milestone 7 hangs up on a pairing request without a word.
      if (greeted) return fail("protocol", OLDER_BRIDGE);
      fail("unreachable");
    };
    socket.onmessage = (event) => {
      let value: unknown;
      try {
        value = JSON.parse(String(event.data));
      } catch {
        return fail("tampered");
      }
      if (typeof value !== "object" || value === null) return fail("tampered");
      const raw = value as Record<string, unknown>;
      // The bridge greets every connection with a challenge; pairing doesn't use it.
      if (raw.type === "challenge") {
        greeted = true;
        if (raw.protocol !== PROTOCOL_VERSION) fail("protocol");
        // Another bridge lives at this address now: not the one the code is for.
        else if (options.setup && raw.bridgeId !== options.setup.bridgeId) fail("unreachable");
        return;
      }
      if (raw.type === "auth_failed") return fail("protocol", OLDER_BRIDGE);
      const message = parsePairBridgeMessage(raw);
      if (!message) return fail("tampered");
      switch (message.type) {
        case "pair_commit":
          if (bridgePub) return fail("tampered");
          bridgePub = message.pub;
          commit = message.commit;
          send({ type: "pair_nonce", nonce: phoneNonce });
          return;
        case "pair_reveal": {
          if (!bridgePub || !commit || codeShown) return fail("tampered");
          if (!checkPairCommitment(commit, bridgePub, keys.pub, message.nonce)) return fail("tampered");
          transcript = { phonePub: keys.pub, bridgePub, phoneNonce, bridgeNonce: message.nonce };
          codeShown = true;
          if (timer !== null) scheduler.clearTimeout(timer);
          if (options.setup) {
            timer = scheduler.setTimeout(() => fail("unreachable"), options.connectTimeoutMs ?? 8_000);
            send({ type: "pair_setup", proof: setupProof(options.setup.secret, options.setup.bridgeId, transcript) });
            return;
          }
          timer = scheduler.setTimeout(() => fail("expired"), options.approvalTimeoutMs ?? PAIR_APPROVAL_TTL_MS + 15_000);
          options.onCode?.(pairingCode(transcript));
          return;
        }
        case "pair_approved": {
          if (!transcript || !bridgePub) return fail("tampered");
          const sealKey = pairSealKey(keys.secretKey, bridgePub, transcript);
          const info = openPairing(options.setup ? setupSealKey(options.setup.secret, sealKey) : sealKey, message);
          if (!info) return fail("tampered");
          settle?.(null, withHostFirst(info, options.host));
          return;
        }
        case "pair_denied":
          return fail(message.reason, MESSAGES[message.reason]);
      }
    };
  });

  return {
    result,
    cancel: () => settle?.(new PairRequestError("cancelled", MESSAGES.cancelled)),
  };
}

/**
 * Claims a bridge with its setup code, trying each of its addresses in turn.
 * Only "not there" moves on to the next one: any other answer is the answer.
 */
export function claimBridge(setup: SetupCode, options: Omit<PairRequestOptions, "host" | "port" | "setup" | "onCode">): PairRequest {
  let current: PairRequest | null = null;
  let cancelled = false;
  const run = async (): Promise<PairingInfo> => {
    for (const host of setup.hosts) {
      if (cancelled) break;
      current = requestPairing({ ...options, host, port: setup.port, setup });
      try {
        return await current.result;
      } catch (error) {
        if (!(error instanceof PairRequestError) || error.code !== "unreachable") throw error;
      }
    }
    throw new PairRequestError(cancelled ? "cancelled" : "unreachable", MESSAGES[cancelled ? "cancelled" : "unreachable"]);
  };
  return {
    result: run(),
    cancel: () => {
      cancelled = true;
      current?.cancel();
    },
  };
}
