import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, constantTimeEqual, fromBase64Url, toBase64Url, utf8Decode, utf8Encode, type RandomBytes } from "./encoding";

/**
 * How a paired phone and the bridge trust each other.
 *
 * Pairing gives each phone its own 32-byte key (in the QR code). The key never
 * travels over the network again:
 *
 *   bridge → phone   challenge: bridge id + 32 random bytes
 *   phone  → bridge  auth: device id + 32 random bytes + HMAC(key, transcript)
 *   bridge → phone   auth_ok: HMAC(key, transcript), so the phone knows it is
 *                    talking to the real bridge, not an impostor on the Wi-Fi
 *
 * Both sides then derive a session key with HKDF from the device key and both
 * random values, and every later message is sealed with XChaCha20-Poly1305.
 * Fresh random values on both sides mean a recorded session can't be replayed.
 */

export const SECURE_PROTOCOL = 2;
export const NONCE_BYTES = 32;
export const DEVICE_KEY_BYTES = 32;
const SEAL_NONCE_BYTES = 24;

export interface HandshakeContext {
  bridgeId: string;
  deviceId: string;
  /** base64url */
  serverNonce: string;
  /** base64url */
  clientNonce: string;
}

export type ProofRole = "client" | "server";

function transcript(role: ProofRole, ctx: HandshakeContext): Uint8Array {
  return utf8Encode(`homeradar/v2/${role}|${ctx.bridgeId}|${ctx.deviceId}|${ctx.serverNonce}|${ctx.clientNonce}`);
}

export function computeProof(key: Uint8Array, role: ProofRole, ctx: HandshakeContext): string {
  return toBase64Url(hmac(sha256, key, transcript(role, ctx)));
}

export function verifyProof(key: Uint8Array, role: ProofRole, ctx: HandshakeContext, proof: unknown): boolean {
  if (typeof proof !== "string" || proof.length > 100) return false;
  let given: Uint8Array;
  try {
    given = fromBase64Url(proof);
  } catch {
    return false;
  }
  return constantTimeEqual(given, hmac(sha256, key, transcript(role, ctx)));
}

export function deriveSessionKey(key: Uint8Array, ctx: HandshakeContext): Uint8Array {
  const salt = concatBytes(fromBase64Url(ctx.serverNonce), fromBase64Url(ctx.clientNonce));
  const info = utf8Encode(`homeradar/v2/session|${ctx.bridgeId}|${ctx.deviceId}`);
  return hkdf(sha256, key, salt, info, 32);
}

export function randomToken(random: RandomBytes, bytes = NONCE_BYTES): string {
  return toBase64Url(random(bytes));
}

/** Who sent a frame: the bridge (server to client) or a phone (client to server). */
export type Direction = "s2c" | "c2s";

export interface SealedFrame {
  type: "sealed";
  /** base64url nonce, 24 bytes */
  n: string;
  /** base64url ciphertext with the Poly1305 tag */
  c: string;
}

export class SecureChannelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecureChannelError";
  }
}

export function isSealedFrame(value: unknown): value is SealedFrame {
  if (typeof value !== "object" || value === null) return false;
  const frame = value as Partial<SealedFrame>;
  return frame.type === "sealed" && typeof frame.n === "string" && typeof frame.c === "string";
}

/**
 * One side of an authenticated session. Each message carries a sequence
 * number inside the encryption, and anything out of order is rejected, so a
 * frame can't be replayed or reordered within the session. The direction is
 * bound in as associated data, so a frame can't be reflected back to its
 * sender either.
 */
export class SecureChannel {
  private sendSeq = 0;
  private recvSeq = 0;
  private readonly outAad: Uint8Array;
  private readonly inAad: Uint8Array;

  constructor(
    private readonly sessionKey: Uint8Array,
    outgoing: Direction,
    private readonly random: RandomBytes,
  ) {
    if (sessionKey.length !== 32) throw new SecureChannelError("Session key must be 32 bytes");
    const incoming: Direction = outgoing === "s2c" ? "c2s" : "s2c";
    this.outAad = utf8Encode(`homeradar/v2/${outgoing}`);
    this.inAad = utf8Encode(`homeradar/v2/${incoming}`);
  }

  /** Encrypts a message and returns the JSON text to send. */
  seal(message: unknown): string {
    this.sendSeq += 1;
    const nonce = this.random(SEAL_NONCE_BYTES);
    if (nonce.length !== SEAL_NONCE_BYTES) throw new SecureChannelError("Random source returned the wrong length");
    const plaintext = utf8Encode(JSON.stringify({ q: this.sendSeq, m: message }));
    const ciphertext = xchacha20poly1305(this.sessionKey, nonce, this.outAad).encrypt(plaintext);
    const frame: SealedFrame = { type: "sealed", n: toBase64Url(nonce), c: toBase64Url(ciphertext) };
    return JSON.stringify(frame);
  }

  /** Decrypts a frame. Throws SecureChannelError if it was tampered with, replayed or malformed. */
  open(frame: SealedFrame): unknown {
    let plaintext: Uint8Array;
    try {
      const nonce = fromBase64Url(frame.n);
      if (nonce.length !== SEAL_NONCE_BYTES) throw new Error("bad nonce");
      plaintext = xchacha20poly1305(this.sessionKey, nonce, this.inAad).decrypt(fromBase64Url(frame.c));
    } catch {
      throw new SecureChannelError("Frame failed authentication");
    }
    let body: { q?: unknown; m?: unknown };
    try {
      body = JSON.parse(utf8Decode(plaintext)) as { q?: unknown; m?: unknown };
    } catch {
      throw new SecureChannelError("Frame is not valid JSON");
    }
    if (typeof body.q !== "number" || !Number.isInteger(body.q) || body.q <= this.recvSeq) {
      throw new SecureChannelError("Frame is out of sequence");
    }
    this.recvSeq = body.q;
    return body.m;
  }
}
