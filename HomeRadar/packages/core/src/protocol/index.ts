import { HISTORY_LIMITS, isVisit, type Visit } from "../history/index";
import type { BridgeHome, BridgeLive, HaStatus } from "../home/types";
import type { Track } from "../plan/presence";
import { isSetupState, parseSetupAction, type SetupAction, type SetupState } from "./setup";
import { parsePairPhoneMessage, type PairPhoneMessage } from "../secure/approval";
import { isSealedFrame, type SealedFrame } from "../secure/handshake";
import { isValidRelay, type RelayInfo } from "../secure/pairing";
import { isAccountId, parsePlanReport, parseSubscriptionInfo, type PlanReport, type SubscriptionInfo } from "../subscription/index";
import {
  IMAGE_CHUNK_BYTES,
  PLAN_LIMITS,
  isImageHash,
  isImageMime,
  parseSharedFloors,
  parseSharedPlan,
  type ImageMime,
  type SharedFloor,
  type SharedPlan,
} from "../sync/plan";

/**
 * Messages between the bridge and paired apps, as JSON over WebSocket.
 *
 * 1. Handshake, in the clear (nothing secret in it): challenge → auth → auth_ok
 *    or auth_failed. See secure/handshake.ts. A phone that isn't paired yet
 *    can answer the challenge with pair_hello instead (milestone 7, pairing by
 *    approval on the home network): see secure/approval.ts.
 * 2. Everything after that travels inside sealed (encrypted) frames.
 *
 * Protocol 1 was milestone 1's unauthenticated demo stream; it is gone.
 *
 * Both sides ignore message types they don't know, so new messages (like the
 * shared floor plan in milestone 3) don't need a new protocol version. Since
 * milestone 5, hello lists the extra things a bridge can do in `features`, so
 * the app can tell an older bridge from one that doesn't answer. Since
 * milestone 6, hello also says how to reach the bridge away from home
 * (`relay`) and whether this device is a phone or a read-only wall screen.
 * Since milestone 8, hello also carries the bridge's plan (`subscription`),
 * and the phone that buys one tells the bridge (subscription_report).
 */

export const PROTOCOL_VERSION = 2;

/** mDNS / Bonjour service type the bridge advertises. */
export const BONJOUR_SERVICE_TYPE = "_homeradar._tcp";

export const DEFAULT_BRIDGE_PORT = 8099;

/** WebSocket path on the bridge. */
export const BRIDGE_WS_PATH = "/ws";

export type AuthFailReason = "unknown_device" | "bad_proof" | "protocol" | "timeout";

/** Handshake messages from the bridge (plain JSON). */
export type HandshakeServerMessage =
  | { type: "challenge"; protocol: number; bridgeId: string; nonce: string }
  | { type: "auth_ok"; proof: string }
  | { type: "auth_failed"; reason: AuthFailReason; message: string };

/** Handshake message from a phone (plain JSON). */
export * from "./setup";

export interface AuthMessage {
  type: "auth";
  protocol: number;
  deviceId: string;
  nonce: string;
  proof: string;
}

export type PlanRejectCode = "conflict" | "missing_image" | "invalid";

/** The bridge's answer to plan_put. */
export type PlanResult =
  | { type: "plan_result"; requestId: string; ok: true; revision: number; updatedAt: number; updatedBy: string }
  | { type: "plan_result"; requestId: string; ok: false; code: "conflict"; message: string; plan: SharedPlan | null }
  | { type: "plan_result"; requestId: string; ok: false; code: "missing_image"; message: string; missing: string[] }
  | { type: "plan_result"; requestId: string; ok: false; code: "invalid"; message: string };

/** Messages about the shared floor plan, from the bridge. */
export type PlanBridgeMessage =
  /** The current plan: sent after hello, and to everyone whenever it changes. Null until a phone saves one. */
  | { type: "plan"; plan: SharedPlan | null }
  | PlanResult
  /** A picture upload arrived whole and matched its hash. */
  | { type: "image_stored"; hash: string }
  | { type: "image_failed"; hash: string; message: string }
  /** One piece of a picture the phone asked for. */
  | { type: "image_data"; hash: string; mime: ImageMime; index: number; total: number; data: string }
  | { type: "image_missing"; hash: string };

/** Things a bridge can do beyond protocol 2's basics, listed in hello. */
export type BridgeFeature =
  | "history"
  /** It reads the room boxes itself: there is no Home Assistant. */
  | "direct"
  /** This phone is an owner, at home: it can set the bridge up (setup.ts). */
  | "setup";

/** A phone can change the plan and delete history; a wall screen only shows them. */
export type DeviceRole = "phone" | "screen";

/**
 * The bridge's answer to history_get. Ongoing visits have `end: null`.
 * keepDays is how many days phones can look back (milestone 8: the plan's
 * days, or 1). shownFrom (milestone 8) is the oldest moment a phone may see:
 * nothing before it is sent.
 */
export type HistoryResult =
  | { type: "history"; requestId: string; ok: true; keepDays: number; now: number; visits: Visit[]; truncated: boolean; shownFrom?: number }
  | { type: "history"; requestId: string; ok: false; message: string };

/** Messages from the bridge inside sealed frames. */
export type BridgeMessage =
  | {
      type: "hello";
      bridgeId: string;
      bridgeName: string;
      version: string;
      protocol: number;
      features?: BridgeFeature[];
      /** Remote access: the relay to use away from home, null when it's off. Older bridges leave it out. */
      relay?: RelayInfo | null;
      role?: DeviceRole;
      /** The bridge's plan (milestone 8). Older bridges leave it out. */
      subscription?: SubscriptionInfo;
    }
  /** The plan changed (bought, renewed, ended): sent to everyone. */
  | { type: "subscription"; subscription: SubscriptionInfo }
  | { type: "home"; home: BridgeHome }
  | { type: "live"; live: BridgeLive }
  | { type: "pong"; ts: number }
  | { type: "error"; code: string; message: string }
  | HistoryResult
  /** History was cleared (from a phone or the setup page): sent to everyone. */
  | { type: "history_cleared"; at: number }
  /** To owners who asked with setup_watch: now, and whenever something changes. */
  | { type: "setup"; setup: SetupState }
  | { type: "setup_result"; requestId: string; ok: boolean; message: string }
  | PlanBridgeMessage;

/** Messages about the shared floor plan, from a phone. */
export type PlanPhoneMessage =
  /** Save the plan. baseRevision is the revision it was edited from (0 if the bridge had none). */
  | { type: "plan_put"; requestId: string; baseRevision: number; floors: SharedFloor[] }
  /** One piece of a picture. `bytes` is the whole file's size; `data` is this piece, base64url. */
  | { type: "image_put"; hash: string; mime: ImageMime; bytes: number; index: number; total: number; data: string }
  | { type: "image_get"; hash: string };

/** Activity history, from a phone. */
export type HistoryPhoneMessage =
  /** Room visits that overlap [from, to), epoch ms. At most HISTORY_LIMITS.rangeMs apart. */
  | { type: "history_get"; requestId: string; from: number; to: number }
  /** Delete all history on the bridge. */
  | { type: "history_clear" };

/**
 * What the store says about this bridge's account (milestone 8), from the
 * phone that bought a plan or looked it up. accountId is the account the
 * phone asked about; the bridge ignores reports about another one.
 */
export type SubscriptionReport = { type: "subscription_report"; accountId: string } & PlanReport;

/** Setting up a standalone bridge, from an owner's phone. */
export type SetupPhoneMessage =
  /** The Set up screen opened or closed. */
  | { type: "setup_watch"; on: boolean }
  | { type: "setup_do"; requestId: string; action: SetupAction };

/** Messages from a phone inside sealed frames. */
export type PhoneMessage = { type: "ping"; ts: number } | PlanPhoneMessage | HistoryPhoneMessage | SubscriptionReport | SetupPhoneMessage;

const PLAN_TYPES = new Set(["plan", "plan_result", "image_stored", "image_failed", "image_data", "image_missing"]);

/** True for the bridge messages the plan sync handles. */
export function isPlanBridgeMessage(message: BridgeMessage): message is PlanBridgeMessage {
  return PLAN_TYPES.has(message.type);
}

/** Longest base64url text for one picture piece. */
const MAX_CHUNK_TEXT = Math.ceil((IMAGE_CHUNK_BYTES * 4) / 3);
const MAX_CHUNKS = Math.ceil(PLAN_LIMITS.imageBytes / IMAGE_CHUNK_BYTES);

const AUTH_FAIL_REASONS = new Set<AuthFailReason>(["unknown_device", "bad_proof", "protocol", "timeout"]);
const HA_STATUSES = new Set<HaStatus>(["connecting", "connected", "not_configured", "auth_failed", "error"]);

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string" || raw.length > 1_000_000) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isNullable = <T>(v: unknown, check: (x: unknown) => x is T): v is T | null => v === null || check(v);

/** A plain handshake message or a sealed frame from the bridge; null if malformed. */
export function parseFromBridge(raw: unknown): HandshakeServerMessage | SealedFrame | null {
  const value = parseJson(raw);
  if (isSealedFrame(value)) return value;
  if (!isObject(value)) return null;
  switch (value.type) {
    case "challenge":
      return isNumber(value.protocol) && isString(value.bridgeId) && isString(value.nonce)
        ? { type: "challenge", protocol: value.protocol, bridgeId: value.bridgeId, nonce: value.nonce }
        : null;
    case "auth_ok":
      return isString(value.proof) ? { type: "auth_ok", proof: value.proof } : null;
    case "auth_failed":
      return AUTH_FAIL_REASONS.has(value.reason as AuthFailReason)
        ? { type: "auth_failed", reason: value.reason as AuthFailReason, message: isString(value.message) ? value.message : "" }
        : null;
    default:
      return null;
  }
}

/** The auth message, a pairing request (milestone 7) or a sealed frame from a phone; null if malformed. */
export function parseFromPhone(raw: unknown): AuthMessage | PairPhoneMessage | SealedFrame | null {
  const value = parseJson(raw);
  if (isSealedFrame(value)) return value;
  if (isObject(value) && (value.type === "pair_hello" || value.type === "pair_nonce" || value.type === "pair_setup")) return parsePairPhoneMessage(value);
  if (!isObject(value) || value.type !== "auth") return null;
  if (!isNumber(value.protocol) || !isString(value.deviceId) || !isString(value.nonce) || !isString(value.proof)) return null;
  return { type: "auth", protocol: value.protocol, deviceId: value.deviceId, nonce: value.nonce, proof: value.proof };
}

function isBridgeHome(v: unknown): v is BridgeHome {
  if (!isObject(v) || !Array.isArray(v.people) || !Array.isArray(v.areas) || !Array.isArray(v.radars)) return false;
  return (
    v.people.every((p) => isObject(p) && isString(p.id) && isString(p.name) && isString(p.initial) && isString(p.color) && isString(p.phoneAreaEntity)) &&
    v.areas.every((a) => isObject(a) && isString(a.id) && isString(a.name)) &&
    v.radars.every((r) => isObject(r) && isString(r.id) && isString(r.name) && isNullable(r.areaId, isString))
  );
}

function isBridgeLive(v: unknown): v is BridgeLive {
  if (!isObject(v) || !isNumber(v.ts) || !HA_STATUSES.has(v.ha as HaStatus)) return false;
  if (!Array.isArray(v.people) || !Array.isArray(v.radars)) return false;
  return (
    v.people.every(
      (p) =>
        isObject(p) &&
        isString(p.personId) &&
        isNullable(p.state, isString) &&
        isNullable(p.areaId, isString) &&
        isNullable(p.areaName, isString) &&
        isNullable(p.since, isNumber),
    ) &&
    v.radars.every(
      (r) =>
        isObject(r) &&
        isString(r.id) &&
        typeof r.available === "boolean" &&
        isNullable(r.updatedAt, isNumber) &&
        Array.isArray(r.targets) &&
        r.targets.every((t) => isObject(t) && isNumber(t.index) && isNumber(t.x) && isNumber(t.y)),
    ) &&
    (v.tracks === undefined || (Array.isArray(v.tracks) && v.tracks.length <= MAX_TRACKS && v.tracks.every(isTrack)))
  );
}

const TRACK_SOURCES = new Set<string>(["phone+radar", "radar", "phone"]);
const MOTION_STATES = new Set<string>(["walking", "still"]);
const MAX_TRACKS = 200;

function isTrack(t: unknown): t is Track {
  return (
    isObject(t) &&
    isString(t.id) &&
    isNullable(t.personId, isString) &&
    isString(t.floorId) &&
    isNullable(t.roomId, isString) &&
    isObject(t.position) &&
    isNumber(t.position.x) &&
    isNumber(t.position.y) &&
    isString(t.source) &&
    TRACK_SOURCES.has(t.source) &&
    isObject(t.motion) &&
    isString(t.motion.state) &&
    MOTION_STATES.has(t.motion.state) &&
    isNumber(t.motion.since) &&
    (t.held === undefined || typeof t.held === "boolean")
  );
}

const isRequestId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const isChunkText = (v: unknown): v is string => typeof v === "string" && v.length <= MAX_CHUNK_TEXT && /^[A-Za-z0-9_-]*$/.test(v);

function isChunkPosition(index: unknown, total: unknown): boolean {
  return Number.isInteger(index) && Number.isInteger(total) && (total as number) >= 1 && (total as number) <= MAX_CHUNKS && (index as number) >= 0 && (index as number) < (total as number);
}

function toPlanResult(value: Record<string, unknown>): PlanResult | null {
  if (!isRequestId(value.requestId)) return null;
  const requestId = value.requestId;
  if (value.ok === true) {
    return Number.isInteger(value.revision) && (value.revision as number) >= 1 && isNumber(value.updatedAt) && isString(value.updatedBy)
      ? { type: "plan_result", requestId, ok: true, revision: value.revision as number, updatedAt: value.updatedAt, updatedBy: value.updatedBy.slice(0, 80) }
      : null;
  }
  if (value.ok !== false || !isString(value.message)) return null;
  const message = value.message.slice(0, 300);
  switch (value.code) {
    case "conflict": {
      const plan = value.plan === null ? null : parseSharedPlan(value.plan);
      if (value.plan !== null && !plan) return null;
      return { type: "plan_result", requestId, ok: false, code: "conflict", message, plan };
    }
    case "missing_image":
      return Array.isArray(value.missing) && value.missing.length <= PLAN_LIMITS.floors && value.missing.every(isImageHash)
        ? { type: "plan_result", requestId, ok: false, code: "missing_image", message, missing: value.missing as string[] }
        : null;
    case "invalid":
      return { type: "plan_result", requestId, ok: false, code: "invalid", message };
    default:
      return null;
  }
}

function toPlanBridgeMessage(value: Record<string, unknown>): PlanBridgeMessage | null {
  switch (value.type) {
    case "plan": {
      if (value.plan === null) return { type: "plan", plan: null };
      const plan = parseSharedPlan(value.plan);
      return plan ? { type: "plan", plan } : null;
    }
    case "plan_result":
      return toPlanResult(value);
    case "image_stored":
      return isImageHash(value.hash) ? { type: "image_stored", hash: value.hash } : null;
    case "image_failed":
      return isImageHash(value.hash) && isString(value.message)
        ? { type: "image_failed", hash: value.hash, message: value.message.slice(0, 300) }
        : null;
    case "image_data":
      return isImageHash(value.hash) && isImageMime(value.mime) && isChunkPosition(value.index, value.total) && isChunkText(value.data)
        ? { type: "image_data", hash: value.hash, mime: value.mime, index: value.index as number, total: value.total as number, data: value.data }
        : null;
    case "image_missing":
      return isImageHash(value.hash) ? { type: "image_missing", hash: value.hash } : null;
    default:
      return null;
  }
}

const BRIDGE_FEATURES = new Set<BridgeFeature>(["history", "direct", "setup"]);

function toHistoryResult(value: Record<string, unknown>): HistoryResult | null {
  if (!isRequestId(value.requestId)) return null;
  if (value.ok === false) return { type: "history", requestId: value.requestId, ok: false, message: isString(value.message) ? value.message.slice(0, 300) : "" };
  if (value.ok !== true || !isNumber(value.keepDays) || !isNumber(value.now) || !Array.isArray(value.visits)) return null;
  if (value.visits.length > HISTORY_LIMITS.visits || !value.visits.every(isVisit)) return null;
  return {
    type: "history",
    requestId: value.requestId,
    ok: true,
    keepDays: value.keepDays,
    now: value.now,
    visits: (value.visits as Visit[]).map((v) => ({ personId: v.personId, floorId: v.floorId, roomId: v.roomId, areaId: v.areaId, name: v.name, start: v.start, end: v.end })),
    truncated: value.truncated === true,
    ...(isNumber(value.shownFrom) ? { shownFrom: value.shownFrom } : {}),
  };
}

/** Validates a decrypted message from the bridge. */
export function toBridgeMessage(value: unknown): BridgeMessage | null {
  if (!isObject(value)) return null;
  if (typeof value.type === "string" && PLAN_TYPES.has(value.type)) return toPlanBridgeMessage(value);
  switch (value.type) {
    case "hello":
      if (!isString(value.bridgeId) || !isString(value.bridgeName) || !isString(value.version) || !isNumber(value.protocol)) return null;
      return {
        type: "hello",
        bridgeId: value.bridgeId,
        bridgeName: value.bridgeName,
        version: value.version,
        protocol: value.protocol,
        // Features this app doesn't know yet are left out.
        features: Array.isArray(value.features) ? value.features.filter((f): f is BridgeFeature => BRIDGE_FEATURES.has(f as BridgeFeature)) : [],
        ...(value.relay === null ? { relay: null } : isValidRelay(value.relay) ? { relay: { url: value.relay.url, relayId: value.relay.relayId } } : {}),
        ...(value.role === "screen" || value.role === "phone" ? { role: value.role } : {}),
        ...(parseSubscriptionInfo(value.subscription) ? { subscription: parseSubscriptionInfo(value.subscription)! } : {}),
      };
    case "subscription": {
      const subscription = parseSubscriptionInfo(value.subscription);
      return subscription ? { type: "subscription", subscription } : null;
    }
    case "history":
      return toHistoryResult(value);
    case "history_cleared":
      return isNumber(value.at) ? { type: "history_cleared", at: value.at } : null;
    case "setup":
      return isSetupState(value.setup) ? { type: "setup", setup: value.setup } : null;
    case "setup_result":
      return isRequestId(value.requestId) && typeof value.ok === "boolean" && isString(value.message)
        ? { type: "setup_result", requestId: value.requestId, ok: value.ok, message: value.message.slice(0, 300) }
        : null;
    case "home":
      return isBridgeHome(value.home) ? (value as BridgeMessage) : null;
    case "live":
      return isBridgeLive(value.live) ? (value as BridgeMessage) : null;
    case "pong":
      return isNumber(value.ts) ? (value as BridgeMessage) : null;
    case "error":
      return isString(value.code) && isString(value.message) ? (value as BridgeMessage) : null;
    default:
      return null;
  }
}

/** Validates a decrypted message from a phone. */
export function toPhoneMessage(value: unknown): PhoneMessage | null {
  if (!isObject(value)) return null;
  switch (value.type) {
    case "ping":
      return isNumber(value.ts) ? { type: "ping", ts: value.ts } : null;
    case "plan_put": {
      if (!isRequestId(value.requestId) || !Number.isInteger(value.baseRevision) || (value.baseRevision as number) < 0) return null;
      const floors = parseSharedFloors(value.floors);
      return floors ? { type: "plan_put", requestId: value.requestId, baseRevision: value.baseRevision as number, floors } : null;
    }
    case "image_put": {
      const bytes = value.bytes;
      if (!isImageHash(value.hash) || !isImageMime(value.mime) || !isChunkPosition(value.index, value.total) || !isChunkText(value.data)) return null;
      if (!Number.isInteger(bytes) || (bytes as number) < 1 || (bytes as number) > PLAN_LIMITS.imageBytes) return null;
      if (value.total !== Math.ceil((bytes as number) / IMAGE_CHUNK_BYTES)) return null;
      return {
        type: "image_put",
        hash: value.hash,
        mime: value.mime,
        bytes: bytes as number,
        index: value.index as number,
        total: value.total as number,
        data: value.data,
      };
    }
    case "image_get":
      return isImageHash(value.hash) ? { type: "image_get", hash: value.hash } : null;
    case "history_get":
      if (!isRequestId(value.requestId) || !isNumber(value.from) || !isNumber(value.to)) return null;
      if (value.to <= value.from || value.to - value.from > HISTORY_LIMITS.rangeMs) return null;
      return { type: "history_get", requestId: value.requestId, from: value.from, to: value.to };
    case "history_clear":
      return { type: "history_clear" };
    case "setup_watch":
      return typeof value.on === "boolean" ? { type: "setup_watch", on: value.on } : null;
    case "setup_do": {
      const action = parseSetupAction(value.action);
      return action && isRequestId(value.requestId) ? { type: "setup_do", requestId: value.requestId, action } : null;
    }
    case "subscription_report": {
      const report = parsePlanReport(value);
      return report && isAccountId(value.accountId) ? { type: "subscription_report", accountId: value.accountId, ...report } : null;
    }
    default:
      return null;
  }
}
