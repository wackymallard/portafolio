import type { BridgeHome, BridgeLive, HaStatus } from "../home/types";
import { isSealedFrame, type SealedFrame } from "../secure/handshake";

/**
 * Messages between the bridge and paired apps, as JSON over WebSocket.
 *
 * 1. Handshake, in the clear (nothing secret in it): challenge → auth → auth_ok
 *    or auth_failed. See secure/handshake.ts.
 * 2. Everything after that travels inside sealed (encrypted) frames.
 *
 * Protocol 1 was milestone 1's unauthenticated demo stream; it is gone.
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
export interface AuthMessage {
  type: "auth";
  protocol: number;
  deviceId: string;
  nonce: string;
  proof: string;
}

/** Messages from the bridge inside sealed frames. */
export type BridgeMessage =
  | { type: "hello"; bridgeId: string; bridgeName: string; version: string; protocol: number }
  | { type: "home"; home: BridgeHome }
  | { type: "live"; live: BridgeLive }
  | { type: "pong"; ts: number }
  | { type: "error"; code: string; message: string };

/** Messages from a phone inside sealed frames. */
export type PhoneMessage = { type: "ping"; ts: number };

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

/** The auth message or a sealed frame from a phone; null if malformed. */
export function parseFromPhone(raw: unknown): AuthMessage | SealedFrame | null {
  const value = parseJson(raw);
  if (isSealedFrame(value)) return value;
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
    )
  );
}

/** Validates a decrypted message from the bridge. */
export function toBridgeMessage(value: unknown): BridgeMessage | null {
  if (!isObject(value)) return null;
  switch (value.type) {
    case "hello":
      return isString(value.bridgeId) && isString(value.bridgeName) && isString(value.version) && isNumber(value.protocol)
        ? (value as BridgeMessage)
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
  if (isObject(value) && value.type === "ping" && isNumber(value.ts)) return { type: "ping", ts: value.ts };
  return null;
}
