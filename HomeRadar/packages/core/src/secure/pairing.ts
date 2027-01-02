import { DEVICE_KEY_BYTES } from "./handshake";
import { fromBase64Url, toBase64Url, type RandomBytes } from "./encoding";

/**
 * The pairing link the bridge shows as a QR code:
 *
 *   homeradar://pair?v=1&b=<bridge id>&n=<bridge name>&h=<host>,<host>&p=<port>&d=<device id>&k=<device key>[&r=<relay url>&ri=<relay id>]
 *
 * Hosts are tried in order: the bridge's IP address first, then its .local
 * name, which iPhones resolve over Bonjour if the IP address changes.
 * `r` and `ri` (milestone 6) are there when remote access is on: the relay
 * that passes encrypted messages between the phone and the bridge away from
 * home. Older apps ignore them. `t=screen` marks a link made for a wall
 * screen (the dashboard), which can only look.
 * Parsing is done by hand because React Native's URL support is partial.
 */

export const PAIRING_PREFIX = "homeradar://pair";

/** Where to reach the bridge away from home (milestone 6). */
export interface RelayInfo {
  /** The relay's address, e.g. https://homeradar-relay.you.workers.dev (no trailing slash). */
  url: string;
  /** Random id naming this bridge's room on the relay. */
  relayId: string;
}

export interface PairingInfo {
  bridgeId: string;
  bridgeName: string;
  hosts: string[];
  port: number;
  deviceId: string;
  /** base64url, 32 bytes */
  key: string;
  /** Present when the bridge has remote access turned on. */
  relay?: RelayInfo;
  /** Made for a wall screen (read-only) rather than a phone. */
  screen?: true;
}

/** What a paired phone stores (in the Keychain on iOS). Same shape as the link. */
export type BridgeCredentials = PairingInfo;

const ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const HOST_PATTERN = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}|[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*)$/;
const MAX_HOSTS = 4;

/**
 * A relay address: https only, except http on this computer (127.0.0.1 or
 * localhost) for trying the relay out with `wrangler dev`.
 */
const RELAY_URL_PATTERN = /^(?:https:\/\/([A-Za-z0-9.-]{1,253})|http:\/\/(localhost|127\.0\.0\.1))(?::(\d{1,5}))?$/;

/** Returns the relay address without a trailing slash, or null if it isn't one. */
export function normalizeRelayUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const url = value.trim().replace(/\/+$/, "");
  const match = RELAY_URL_PATTERN.exec(url);
  if (!match) return null;
  if (match[1] !== undefined && !isValidHost(match[1])) return null;
  if (match[3] !== undefined && (Number(match[3]) < 1 || Number(match[3]) > 65535)) return null;
  return url.toLowerCase();
}

export function isValidRelay(value: unknown): value is RelayInfo {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Partial<RelayInfo>;
  return normalizeRelayUrl(r.url) === r.url && isValidId(r.relayId);
}

/** The relay's WebSocket address for phones and screens. */
export function relaySocketUrl(relay: RelayInfo): string {
  return `${relay.url.replace(/^http/, "ws")}/phone/${relay.relayId}`;
}

/** The relay's host name, for showing which way the app is connected. */
export function relayHost(relay: RelayInfo): string {
  return relay.url.replace(/^https?:\/\//, "").replace(/:\d+$/, "");
}

export function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_PATTERN.test(value);
}

export function isValidHost(value: unknown): value is string {
  return typeof value === "string" && value.length <= 253 && HOST_PATTERN.test(value);
}

export function randomId(random: RandomBytes, bytes = 12): string {
  return toBase64Url(random(bytes));
}

export function generateDeviceKey(random: RandomBytes): string {
  return toBase64Url(random(DEVICE_KEY_BYTES));
}

export function decodeDeviceKey(key: string): Uint8Array {
  const bytes = fromBase64Url(key);
  if (bytes.length !== DEVICE_KEY_BYTES) throw new Error("Device key must be 32 bytes");
  return bytes;
}

export function encodePairingLink(info: PairingInfo): string {
  const params: [string, string][] = [
    ["v", "1"],
    ["b", info.bridgeId],
    ["n", info.bridgeName],
    ["h", info.hosts.join(",")],
    ["p", String(info.port)],
    ["d", info.deviceId],
    ["k", info.key],
  ];
  if (info.relay) params.push(["r", info.relay.url], ["ri", info.relay.relayId]);
  if (info.screen) params.push(["t", "screen"]);
  return `${PAIRING_PREFIX}?${params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** Returns the pairing details, or null if the text is not a valid HomeRadar pairing link. */
export function parsePairingLink(text: string): PairingInfo | null {
  const trimmed = text.trim();
  if (!trimmed.toLowerCase().startsWith(`${PAIRING_PREFIX}?`)) return null;
  const query = trimmed.slice(PAIRING_PREFIX.length + 1);
  const params = new Map<string, string>();
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    try {
      params.set(part.slice(0, eq), decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " ")));
    } catch {
      return null;
    }
  }
  if (params.get("v") !== "1") return null;
  const bridgeId = params.get("b");
  const deviceId = params.get("d");
  const key = params.get("k");
  const port = Number(params.get("p"));
  const hosts = (params.get("h") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const bridgeName = (params.get("n") ?? "").trim().slice(0, 64) || "HomeRadar Bridge";
  if (!isValidId(bridgeId) || !isValidId(deviceId) || typeof key !== "string") return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (hosts.length === 0 || hosts.length > MAX_HOSTS || !hosts.every(isValidHost)) return null;
  try {
    decodeDeviceKey(key);
  } catch {
    return null;
  }
  const info: PairingInfo = { bridgeId, bridgeName, hosts, port, deviceId, key };
  if (params.has("r") || params.has("ri")) {
    const relay = { url: normalizeRelayUrl(params.get("r")) ?? "", relayId: params.get("ri") ?? "" };
    // A broken relay part doesn't spoil the pairing: the phone still works at home.
    if (isValidRelay(relay)) info.relay = relay;
  }
  if (params.get("t") === "screen") info.screen = true;
  return info;
}

/** Checks stored credentials, e.g. after reading them back from the Keychain. */
export function isValidCredentials(value: unknown): value is BridgeCredentials {
  if (typeof value !== "object" || value === null) return false;
  const c = value as Partial<BridgeCredentials>;
  if (!isValidId(c.bridgeId) || !isValidId(c.deviceId) || typeof c.key !== "string" || typeof c.bridgeName !== "string") {
    return false;
  }
  if (!Array.isArray(c.hosts) || c.hosts.length === 0 || !c.hosts.every(isValidHost)) return false;
  if (typeof c.port !== "number" || !Number.isInteger(c.port) || c.port < 1 || c.port > 65535) return false;
  if (c.relay !== undefined && !isValidRelay(c.relay)) return false;
  if (c.screen !== undefined && c.screen !== true) return false;
  try {
    decodeDeviceKey(c.key);
  } catch {
    return false;
  }
  return true;
}
