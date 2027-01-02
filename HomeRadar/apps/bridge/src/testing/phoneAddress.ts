import { createCipheriv } from "node:crypto";

/** Makes an address as a phone with this key would. */
export function addressFor(keyHex: string, random: number): bigint {
  const prand = (random & 0x3fffff) | 0x400000;
  const block = Buffer.alloc(16);
  block.writeUIntBE(prand, 13, 3);
  const hash = createCipheriv("aes-128-ecb", Buffer.from(keyHex, "hex"), null).update(block).readUIntBE(13, 3);
  return (BigInt(prand) << 24n) | BigInt(hash);
}
