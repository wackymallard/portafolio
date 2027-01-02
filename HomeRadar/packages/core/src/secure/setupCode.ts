import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { decodeExact, type PairTranscript } from "./approval";
import { constantTimeEqual, fromBase64Url, toBase64Url, utf8Encode, type RandomBytes } from "./encoding";
import { isValidHost, isValidId } from "./pairing";

/**
 * Setting up a bridge that has no screen (the kit). Its sticker, or its setup
 * page if it has one, shows a setup code:
 *
 *   homeradar://setup?v=1&b=<bridge id>&h=<host>,<host>&p=<port>&s=<setup secret>
 *
 * Scanning it pairs the phone without anyone tapping Approve, and makes it an
 * owner: a phone that can add room boxes, people and other phones. The secret
 * works once; the bridge forgets it when that phone first connects.
 *
 * The exchange is the one in approval.ts. In place of comparing 6 digits, the
 * phone sends a proof that it has the secret, made over this exchange's keys
 * and nonces, and the bridge's answer is encrypted with a key that needs the
 * secret too. So someone in the middle can neither pass the proof on nor
 * pretend to be the bridge, and the secret itself never travels.
 */

export const SETUP_PREFIX = "homeradar://setup";
export const SETUP_SECRET_BYTES = 16;
const MAX_HOSTS = 4;

export interface SetupCode {
  bridgeId: string;
  hosts: string[];
  port: number;
  /** base64url, 16 bytes */
  secret: string;
}

export function newSetupSecret(random: RandomBytes): string {
  return toBase64Url(random(SETUP_SECRET_BYTES));
}

export function isSetupSecret(value: unknown): value is string {
  return decodeExact(value, SETUP_SECRET_BYTES) !== null;
}

export function encodeSetupLink(code: SetupCode): string {
  return `${SETUP_PREFIX}?v=1&b=${code.bridgeId}&h=${code.hosts.join(",")}&p=${code.port}&s=${code.secret}`;
}

export function isSetupLink(text: string): boolean {
  return text.trim().toLowerCase().startsWith(`${SETUP_PREFIX}?`);
}

/** The setup code, or null if the text isn't one. */
export function parseSetupLink(text: string): SetupCode | null {
  const trimmed = text.trim();
  if (!isSetupLink(trimmed)) return null;
  const params = new Map<string, string>();
  for (const part of trimmed.slice(SETUP_PREFIX.length + 1).split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    try {
      params.set(part.slice(0, eq), decodeURIComponent(part.slice(eq + 1)));
    } catch {
      return null;
    }
  }
  const bridgeId = params.get("b");
  const secret = params.get("s");
  const port = Number(params.get("p"));
  const hosts = (params.get("h") ?? "").split(",").filter(Boolean);
  if (params.get("v") !== "1" || !isValidId(bridgeId) || !isSetupSecret(secret)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return null;
  if (hosts.length === 0 || hosts.length > MAX_HOSTS || !hosts.every(isValidHost)) return null;
  return { bridgeId, hosts, port, secret };
}

/** Shows that the phone has the setup secret, for this exchange only. */
export function setupProof(secret: string, bridgeId: string, t: PairTranscript): string {
  const text = `homeradar/setup/phone|${bridgeId}|${t.phonePub}|${t.bridgePub}|${t.phoneNonce}|${t.bridgeNonce}`;
  return toBase64Url(hmac(sha256, fromBase64Url(secret), utf8Encode(text)));
}

export function checkSetupProof(proof: string, secret: string, bridgeId: string, t: PairTranscript): boolean {
  const given = decodeExact(proof, 32);
  return given !== null && constantTimeEqual(given, fromBase64Url(setupProof(secret, bridgeId, t)));
}

/** The pairing's key (approval.ts pairSealKey), mixed with the secret: only the bridge that made the code can use it. */
export function setupSealKey(secret: string, sealKey: Uint8Array): Uint8Array {
  return hmac(sha256, fromBase64Url(secret), sealKey);
}
