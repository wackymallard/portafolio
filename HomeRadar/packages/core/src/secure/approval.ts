import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  concatBytes,
  constantTimeEqual,
  fromBase64Url,
  toBase64Url,
  utf8Decode,
  utf8Encode,
  type RandomBytes,
} from "./encoding";
import { isValidCredentials, isValidHost, type PairingInfo } from "./pairing";
import { NONCE_BYTES } from "./handshake";

/**
 * Pairing by approval (milestone 7): the app finds the bridge on the home
 * network and asks to pair; the phone and the bridge's setup page each show a
 * 6-digit code, and you tap Approve on the setup page if they match. Nothing
 * needs scanning, and the phone's key still never travels in the clear.
 *
 * It's the "numeric comparison" used to pair Bluetooth devices:
 *
 *   phone  → bridge  pair_hello:  phone's one-time X25519 public key (A)
 *   bridge → phone   pair_commit: bridge's one-time public key (B) and a
 *                                commitment SHA-256(B | A | Nb) to a random Nb
 *   phone  → bridge  pair_nonce:  a random Na
 *   bridge → phone   pair_reveal: Nb; the phone checks it against the commitment
 *
 * Both sides then show code = SHA-256(A | B | Na | Nb) as 6 digits. Someone in
 * the middle would have swapped in their own keys, so the two codes would only
 * match by a one-in-a-million chance, and the commitment stops them from
 * trying values until they do: the bridge is bound to Nb before it sees Na.
 *
 * When you approve, the bridge makes the phone a device key as for a QR code
 * and sends the same details (pairing link fields) encrypted with a key both
 * sides derive from the X25519 secret. Pairing this way only works on the home
 * network, never through the relay.
 */

export const PAIR_CODE_DIGITS = 6;
/** How long a request waits for Approve on the setup page. */
export const PAIR_APPROVAL_TTL_MS = 3 * 60_000;
/** Requests waiting at once; more are turned away so nobody can flood the setup page. */
export const MAX_PENDING_PAIRINGS = 3;
const KEY_BYTES = 32;
const SEAL_NONCE_BYTES = 24;
const LABEL_MAX = 40;

export type PairDeniedReason = "denied" | "expired" | "busy" | "not_here" | "protocol" | "setup_code";

/** Plain JSON from a phone that wants to pair (instead of auth). */
export type PairPhoneMessage =
  | { type: "pair_hello"; protocol: number; pub: string; label?: string; setup?: true }
  | { type: "pair_nonce"; nonce: string }
  /** In place of waiting for Approve: proof of the bridge's setup code (setupCode.ts). */
  | { type: "pair_setup"; proof: string };

/** Plain JSON from the bridge while pairing. */
export type PairBridgeMessage =
  | { type: "pair_commit"; pub: string; commit: string }
  | { type: "pair_reveal"; nonce: string }
  | { type: "pair_approved"; n: string; c: string }
  | { type: "pair_denied"; reason: PairDeniedReason; message: string };

export interface PairKeys {
  secretKey: Uint8Array;
  /** base64url, 32 bytes */
  pub: string;
}

export function newPairKeys(random: RandomBytes): PairKeys {
  const secretKey = random(KEY_BYTES);
  if (secretKey.length !== KEY_BYTES) throw new Error("Random source returned the wrong length");
  return { secretKey, pub: toBase64Url(x25519.getPublicKey(secretKey)) };
}

export function newPairNonce(random: RandomBytes): string {
  return toBase64Url(random(NONCE_BYTES));
}

/** A base64url value of exactly `bytes` bytes, or null. */
export function decodeExact(value: unknown, bytes: number): Uint8Array | null {
  if (typeof value !== "string" || value.length > 100) return null;
  try {
    const decoded = fromBase64Url(value);
    return decoded.length === bytes ? decoded : null;
  } catch {
    return null;
  }
}

/** The bridge's commitment to its nonce, made before it sees the phone's. */
export function pairCommitment(bridgePub: string, phonePub: string, bridgeNonce: string): string {
  return toBase64Url(
    sha256(concatBytes(utf8Encode("homeradar/pair/commit|"), fromBase64Url(bridgePub), fromBase64Url(phonePub), fromBase64Url(bridgeNonce))),
  );
}

export function checkPairCommitment(commit: string, bridgePub: string, phonePub: string, bridgeNonce: string): boolean {
  const given = decodeExact(commit, 32);
  if (!given) return false;
  return constantTimeEqual(given, fromBase64Url(pairCommitment(bridgePub, phonePub, bridgeNonce)));
}

export interface PairTranscript {
  phonePub: string;
  bridgePub: string;
  phoneNonce: string;
  bridgeNonce: string;
}

/** The 6 digits both screens show, e.g. "042917". */
export function pairingCode(t: PairTranscript): string {
  const digest = sha256(
    concatBytes(
      utf8Encode("homeradar/pair/code|"),
      fromBase64Url(t.phonePub),
      fromBase64Url(t.bridgePub),
      fromBase64Url(t.phoneNonce),
      fromBase64Url(t.bridgeNonce),
    ),
  );
  const n = ((digest[0]! << 24) | (digest[1]! << 16) | (digest[2]! << 8) | digest[3]!) >>> 0;
  return String(n % 10 ** PAIR_CODE_DIGITS).padStart(PAIR_CODE_DIGITS, "0");
}

/** "042917" → "042 917", easier to compare at a glance. */
export function formatPairingCode(code: string): string {
  return code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code;
}

/** The key that protects the approved pairing details. */
export function pairSealKey(ownSecret: Uint8Array, peerPub: string, t: PairTranscript): Uint8Array {
  const shared = x25519.getSharedSecret(ownSecret, fromBase64Url(peerPub));
  const salt = concatBytes(fromBase64Url(t.phoneNonce), fromBase64Url(t.bridgeNonce));
  const info = utf8Encode(`homeradar/pair/seal|${t.phonePub}|${t.bridgePub}`);
  return hkdf(sha256, shared, salt, info, 32);
}

const APPROVED_AAD = utf8Encode("homeradar/pair/approved");

export function sealPairing(key: Uint8Array, info: PairingInfo, random: RandomBytes): { n: string; c: string } {
  const nonce = random(SEAL_NONCE_BYTES);
  const ciphertext = xchacha20poly1305(key, nonce, APPROVED_AAD).encrypt(utf8Encode(JSON.stringify(info)));
  return { n: toBase64Url(nonce), c: toBase64Url(ciphertext) };
}

/** The pairing details, or null if they were tampered with or aren't valid. */
export function openPairing(key: Uint8Array, sealed: { n: string; c: string }): PairingInfo | null {
  try {
    const nonce = fromBase64Url(sealed.n);
    if (nonce.length !== SEAL_NONCE_BYTES) return null;
    const plain = xchacha20poly1305(key, nonce, APPROVED_AAD).decrypt(fromBase64Url(sealed.c));
    const info = JSON.parse(utf8Decode(plain)) as unknown;
    if (!isValidCredentials(info) || (info as PairingInfo).screen) return null;
    return info;
  } catch {
    return null;
  }
}

/** What a phone calls itself on the setup page ("iPhone"): letters, digits and simple punctuation only. */
export function cleanPairLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[^\p{L}\p{N} '’()._-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LABEL_MAX);
}

export function parsePairPhoneMessage(value: Record<string, unknown>): PairPhoneMessage | null {
  if (value.type === "pair_hello") {
    if (typeof value.protocol !== "number" || !decodeExact(value.pub, KEY_BYTES)) return null;
    const label = cleanPairLabel(value.label);
    return { type: "pair_hello", protocol: value.protocol, pub: value.pub as string, ...(label ? { label } : {}), ...(value.setup === true ? { setup: true as const } : {}) };
  }
  if (value.type === "pair_setup") {
    return decodeExact(value.proof, 32) ? { type: "pair_setup", proof: value.proof as string } : null;
  }
  if (value.type === "pair_nonce") {
    if (!decodeExact(value.nonce, NONCE_BYTES)) return null;
    return { type: "pair_nonce", nonce: value.nonce as string };
  }
  return null;
}

const DENIED_REASONS = new Set<PairDeniedReason>(["denied", "expired", "busy", "not_here", "protocol", "setup_code"]);

export function parsePairBridgeMessage(value: Record<string, unknown>): PairBridgeMessage | null {
  switch (value.type) {
    case "pair_commit":
      if (!decodeExact(value.pub, KEY_BYTES) || !decodeExact(value.commit, 32)) return null;
      return { type: "pair_commit", pub: value.pub as string, commit: value.commit as string };
    case "pair_reveal":
      if (!decodeExact(value.nonce, NONCE_BYTES)) return null;
      return { type: "pair_reveal", nonce: value.nonce as string };
    case "pair_approved":
      if (typeof value.n !== "string" || typeof value.c !== "string" || value.c.length > 8_000) return null;
      return { type: "pair_approved", n: value.n, c: value.c };
    case "pair_denied":
      if (!DENIED_REASONS.has(value.reason as PairDeniedReason)) return null;
      return {
        type: "pair_denied",
        reason: value.reason as PairDeniedReason,
        message: typeof value.message === "string" ? value.message.slice(0, 300) : "",
      };
    default:
      return null;
  }
}

/** Puts the address that answered first, so the phone tries it first next time. */
export function withHostFirst(info: PairingInfo, host: string): PairingInfo {
  if (!isValidHost(host)) return info;
  const hosts = [host, ...info.hosts.filter((h) => h.toLowerCase() !== host.toLowerCase())].slice(0, 4);
  return { ...info, hosts };
}
