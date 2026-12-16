import type { Snapshot } from "../plan/presence";
import type { HomeConfig } from "../plan/types";

/**
 * Messages between the bridge and the apps. JSON over WebSocket.
 * Milestone 2 adds the pairing handshake and the encryption envelope; the
 * message bodies below stay the same.
 */

export const PROTOCOL_VERSION = 1;

/** mDNS / Bonjour service type the bridge advertises. */
export const BONJOUR_SERVICE_TYPE = "_homeradar._tcp";

export const DEFAULT_BRIDGE_PORT = 8099;

export type ServerMessage =
  | { type: "hello"; protocol: number; bridgeId: string; bridgeName: string; demo: boolean }
  | { type: "config"; config: HomeConfig }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "error"; code: string; message: string };

export type ClientMessage =
  | { type: "hello"; protocol: number; deviceId: string }
  | { type: "ping"; ts: number };

const SERVER_TYPES = new Set<ServerMessage["type"]>(["hello", "config", "snapshot", "error"]);

/** Parses a message from the bridge. Returns null for anything malformed. */
export function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const type = (value as { type?: unknown }).type;
  if (typeof type !== "string" || !SERVER_TYPES.has(type as ServerMessage["type"])) return null;
  const message = value as ServerMessage;
  switch (message.type) {
    case "hello":
      return typeof message.protocol === "number" ? message : null;
    case "config":
      return Array.isArray(message.config?.floors) ? message : null;
    case "snapshot":
      return Array.isArray(message.snapshot?.tracks) ? message : null;
    case "error":
      return typeof message.message === "string" ? message : null;
  }
}

export function encodeMessage(message: ServerMessage | ClientMessage): string {
  return JSON.stringify(message);
}
