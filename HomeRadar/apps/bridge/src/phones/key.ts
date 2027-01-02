import { createCipheriv } from "node:crypto";

/**
 * Recognising a phone. Phones broadcast Bluetooth under a private address
 * that changes every few minutes. Only someone with the phone's key (its
 * IRK, 16 bytes) can tell that two such addresses are the same phone.
 */

/**
 * Reads a key as people will have it: base64 from a Mac's Keychain (stored
 * back to front there) or 32 hex digits, as Home Assistant's Private BLE
 * Device accepts. Returns 32 lower-case hex digits, or null.
 */
export function parsePhoneKey(text: string): string | null {
  const key = text.trim().replace(/^irk:/i, "");
  if (/^[A-Za-z0-9+/]{22}==$/.test(key)) return Buffer.from(key, "base64").reverse().toString("hex");
  return /^[0-9a-f]{32}$/i.test(key) ? key.toLowerCase() : null;
}

/** Whether this address was made with this key (Bluetooth Core spec, Vol 3 Part H, 2.2.2). */
export function addressMatchesKey(address: bigint, keyHex: string): boolean {
  // Resolvable private addresses start with the bits 01.
  if (address >> 46n !== 1n) return false;
  const block = Buffer.alloc(16);
  block.writeUIntBE(Number(address >> 24n), 13, 3);
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(keyHex, "hex"), null);
  return cipher.update(block).readUIntBE(13, 3) === Number(address & 0xffffffn);
}

/** Remembers each address's answer, so each one costs a calculation once. Kept in memory only. */
export class PhoneMatcher {
  private answers = new Map<bigint, string | null>();
  private phones: readonly { personId: string; key: string }[] = [];

  constructor(private readonly limit = 4_000) {}

  setPhones(phones: readonly { personId: string; key: string }[]): void {
    this.phones = phones;
    this.answers.clear();
  }

  /** Whose phone this is, or null: someone else's device. */
  match(address: bigint): string | null {
    const known = this.answers.get(address);
    if (known !== undefined) return known;
    const personId = this.phones.find((p) => addressMatchesKey(address, p.key))?.personId ?? null;
    // Passers-by leave addresses behind: forget them all now and then.
    if (this.answers.size >= this.limit) this.answers.clear();
    this.answers.set(address, personId);
    return personId;
  }
}
