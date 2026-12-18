/**
 * The relay's rules, shared by the Cloudflare Durable Object (worker.ts) and
 * the Node version used in tests (node.ts).
 *
 * One room per bridge, named by a random relay ID. The bridge keeps one
 * WebSocket open to its room; each phone or wall screen that connects gets a
 * connection id, and everything it sends is passed to the bridge inside an
 * envelope, and back. The relay never looks inside `d`: after the handshake
 * (which carries no secrets) every message is encrypted with a key only the
 * phone and the bridge have.
 *
 * Envelopes, as JSON text:
 *   relay → bridge   {"t":"open","c":"<conn>"}  {"t":"msg","c":"<conn>","d":"<text>"}  {"t":"close","c":"<conn>"}
 *   bridge → relay   {"t":"msg","c":"<conn>","d":"<text>"}  {"t":"close","c":"<conn>"}
 * The bridge also sends the text "ping" now and then; the relay answers "pong".
 */

/** Phone sockets are closed with this when the bridge isn't connected (the app shows why). */
export const BRIDGE_OFFLINE = 4004;
/** The old bridge connection, when the bridge connects again. */
export const REPLACED = 4000;
export const TOO_MANY = 4008;

/** Phones and screens connected through one room at once. */
export const MAX_PHONES = 16;
/** Largest message passed on, in characters (a floor plan picture travels in pieces well below this). */
export const MAX_MESSAGE = 2_000_000;

const RELAY_ID = /^[A-Za-z0-9_-]{16,64}$/;
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;
const CONN_ID = /^[0-9a-f]{12}$/;

export type Role = "bridge" | "phone";

export function isRelayId(value: string): boolean {
  return RELAY_ID.test(value);
}

export function isBridgeToken(value: string): boolean {
  return TOKEN.test(value);
}

/** Splits /bridge/<relay id> or /phone/<relay id>; null for anything else. */
export function parseRelayPath(pathname: string): { role: Role; relayId: string } | null {
  const match = /^\/(bridge|phone)\/([^/]+)$/.exec(pathname);
  if (!match || !isRelayId(match[2]!)) return null;
  return { role: match[1] as Role, relayId: match[2]! };
}

export function newConnId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The bridge token is never stored, only its SHA-256. */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The sockets of one room, however the platform keeps them. */
export interface RoomSockets<S> {
  /** The connected bridge, leaving out `except` (a socket that is closing). */
  bridge(except?: S): S | null;
  phone(connId: string): S | null;
  phones(): S[];
  send(socket: S, text: string): void;
  close(socket: S, code: number, reason: string): void;
}

export type BridgeEnvelope = { t: "msg"; c: string; d: string } | { t: "close"; c: string };

export function parseBridgeEnvelope(text: string): BridgeEnvelope | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.c !== "string" || !CONN_ID.test(v.c)) return null;
  if (v.t === "close") return { t: "close", c: v.c };
  if (v.t === "msg" && typeof v.d === "string") return { t: "msg", c: v.c, d: v.d };
  return null;
}

/** A phone may join: tells the bridge. Returns a close code if it may not. */
export function phoneJoined<S>(room: RoomSockets<S>, connId: string): number | null {
  const bridge = room.bridge();
  if (!bridge) return BRIDGE_OFFLINE;
  if (room.phones().length > MAX_PHONES) return TOO_MANY;
  room.send(bridge, JSON.stringify({ t: "open", c: connId }));
  return null;
}

export function fromPhone<S>(room: RoomSockets<S>, phone: S, connId: string, text: string): void {
  const bridge = room.bridge();
  if (!bridge) return room.close(phone, BRIDGE_OFFLINE, "Bridge offline");
  if (text.length > MAX_MESSAGE) return room.close(phone, 1009, "Message too big");
  room.send(bridge, JSON.stringify({ t: "msg", c: connId, d: text }));
}

export function phoneLeft<S>(room: RoomSockets<S>, connId: string): void {
  const bridge = room.bridge();
  if (bridge) room.send(bridge, JSON.stringify({ t: "close", c: connId }));
}

export function fromBridge<S>(room: RoomSockets<S>, text: string): void {
  const envelope = parseBridgeEnvelope(text);
  if (!envelope) return;
  const phone = room.phone(envelope.c);
  if (!phone) return;
  if (envelope.t === "close") room.close(phone, 1000, "Closed by the bridge");
  else room.send(phone, envelope.d);
}

/** The bridge went away (and no newer connection replaced it): phones can't stay. */
export function bridgeLeft<S>(room: RoomSockets<S>, closing: S): void {
  if (room.bridge(closing)) return;
  for (const phone of room.phones()) room.close(phone, BRIDGE_OFFLINE, "Bridge offline");
}

/**
 * A bridge connected: the previous bridge connection and every phone are
 * closed (the new connection doesn't know them; they reconnect at once).
 */
export function bridgeJoining<S>(room: RoomSockets<S>): void {
  const old = room.bridge();
  if (old) room.close(old, REPLACED, "Replaced by a new connection");
  for (const phone of room.phones()) room.close(phone, BRIDGE_OFFLINE, "Bridge reconnected");
}
