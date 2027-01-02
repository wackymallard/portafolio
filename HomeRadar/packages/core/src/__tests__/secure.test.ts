import { describe, expect, it } from "vitest";
import {
  SecureChannel,
  SecureChannelError,
  computeProof,
  constantTimeEqual,
  decodeDeviceKey,
  deriveSessionKey,
  encodePairingLink,
  fromBase64Url,
  generateDeviceKey,
  isValidCredentials,
  parsePairingLink,
  normalizeRelayUrl,
  relaySocketUrl,
  randomId,
  randomToken,
  toBase64Url,
  utf8Decode,
  utf8Encode,
  verifyProof,
  type HandshakeContext,
  type PairingInfo,
  type SealedFrame,
} from "../secure/index";

const random = (n: number): Uint8Array => {
  const bytes = new Uint8Array(n);
  (globalThis as unknown as { crypto: { getRandomValues(b: Uint8Array): void } }).crypto.getRandomValues(bytes);
  return bytes;
};

describe("encoding", () => {
  it("round-trips base64url for every length", () => {
    for (let n = 0; n < 40; n++) {
      const bytes = random(n);
      const text = toBase64Url(bytes);
      expect(text).not.toMatch(/[+/=]/);
      expect([...fromBase64Url(text)]).toEqual([...bytes]);
    }
  });

  it("matches a known base64url value and accepts standard base64", () => {
    expect(toBase64Url(Uint8Array.from([0xfb, 0xff, 0xbf]))).toBe("-_-_");
    expect([...fromBase64Url("+/+/")]).toEqual([0xfb, 0xff, 0xbf]);
    expect(() => fromBase64Url("ab$c")).toThrow();
    expect(() => fromBase64Url("abcde")).toThrow();
  });

  it("round-trips UTF-8 including accents and emoji", () => {
    for (const text of ["", "plain", "Comedor · Cocina", "Sala de estar ñ", "🏠 home", "日本語"]) {
      expect(utf8Decode(utf8Encode(text))).toBe(text);
    }
    expect([...utf8Encode("é")]).toEqual([0xc3, 0xa9]);
  });

  it("rejects malformed UTF-8", () => {
    expect(() => utf8Decode(Uint8Array.from([0xc3]))).toThrow();
    expect(() => utf8Decode(Uint8Array.from([0xff]))).toThrow();
    expect(() => utf8Decode(Uint8Array.from([0xe0, 0x80, 0x80]))).toThrow(); // overlong
  });

  it("compares in constant time", () => {
    expect(constantTimeEqual(Uint8Array.from([1, 2]), Uint8Array.from([1, 2]))).toBe(true);
    expect(constantTimeEqual(Uint8Array.from([1, 2]), Uint8Array.from([1, 3]))).toBe(false);
    expect(constantTimeEqual(Uint8Array.from([1]), Uint8Array.from([1, 2]))).toBe(false);
  });
});

describe("handshake", () => {
  const key = decodeDeviceKey(generateDeviceKey(random));
  const ctx: HandshakeContext = {
    bridgeId: randomId(random),
    deviceId: randomId(random),
    serverNonce: randomToken(random),
    clientNonce: randomToken(random),
  };

  it("accepts the right key and rejects anything else", () => {
    const proof = computeProof(key, "client", ctx);
    expect(verifyProof(key, "client", ctx, proof)).toBe(true);
    const otherKey = decodeDeviceKey(generateDeviceKey(random));
    expect(verifyProof(otherKey, "client", ctx, proof)).toBe(false);
    expect(verifyProof(key, "client", { ...ctx, serverNonce: randomToken(random) }, proof)).toBe(false);
    expect(verifyProof(key, "client", { ...ctx, deviceId: randomId(random) }, proof)).toBe(false);
    expect(verifyProof(key, "client", ctx, "not base64!")).toBe(false);
    expect(verifyProof(key, "client", ctx, 42)).toBe(false);
  });

  it("uses different proofs for each direction", () => {
    const clientProof = computeProof(key, "client", ctx);
    expect(verifyProof(key, "server", ctx, clientProof)).toBe(false);
  });

  it("derives the same session key on both sides, and a new one per session", () => {
    const a = deriveSessionKey(key, ctx);
    const b = deriveSessionKey(key, { ...ctx });
    expect(a.length).toBe(32);
    expect(constantTimeEqual(a, b)).toBe(true);
    expect(constantTimeEqual(a, deriveSessionKey(key, { ...ctx, clientNonce: randomToken(random) }))).toBe(false);
  });
});

describe("SecureChannel", () => {
  const sessionKey = random(32);
  const pair = () => ({
    bridge: new SecureChannel(sessionKey, "s2c", random),
    phone: new SecureChannel(sessionKey, "c2s", random),
  });

  it("delivers messages in both directions", () => {
    const { bridge, phone } = pair();
    const frame = JSON.parse(bridge.seal({ type: "live", people: ["Juan"] })) as SealedFrame;
    expect(frame.type).toBe("sealed");
    expect(frame.c).not.toContain("Juan");
    expect(phone.open(frame)).toEqual({ type: "live", people: ["Juan"] });
    expect(bridge.open(JSON.parse(phone.seal({ type: "ping", ts: 1 })) as SealedFrame)).toEqual({ type: "ping", ts: 1 });
  });

  it("rejects a tampered frame", () => {
    const { bridge, phone } = pair();
    const frame = JSON.parse(bridge.seal({ hello: true })) as SealedFrame;
    const bytes = fromBase64Url(frame.c);
    bytes[0] = bytes[0]! ^ 1;
    expect(() => phone.open({ ...frame, c: toBase64Url(bytes) })).toThrow(SecureChannelError);
  });

  it("rejects a replayed or reordered frame", () => {
    const { bridge, phone } = pair();
    const first = JSON.parse(bridge.seal(1)) as SealedFrame;
    const second = JSON.parse(bridge.seal(2)) as SealedFrame;
    expect(phone.open(second)).toBe(2);
    expect(() => phone.open(first)).toThrow(/sequence/);
    expect(() => phone.open(second)).toThrow(/sequence/);
  });

  it("rejects a frame reflected back to its sender", () => {
    const { bridge } = pair();
    const frame = JSON.parse(bridge.seal("echo")) as SealedFrame;
    expect(() => bridge.open(frame)).toThrow(SecureChannelError);
  });

  it("rejects a frame sealed with another session key", () => {
    const bridge = new SecureChannel(random(32), "s2c", random);
    const phone = new SecureChannel(sessionKey, "c2s", random);
    expect(() => phone.open(JSON.parse(bridge.seal("x")) as SealedFrame)).toThrow(SecureChannelError);
  });
});

describe("pairing links", () => {
  const info: PairingInfo = {
    bridgeId: randomId(random),
    bridgeName: "Juan's Mac & bridge",
    hosts: ["192.168.1.20", "Juans-MacBook-Pro.local"],
    port: 8099,
    deviceId: randomId(random),
    key: generateDeviceKey(random),
  };

  it("round-trips", () => {
    const link = encodePairingLink(info);
    expect(link.startsWith("homeradar://pair?v=1&")).toBe(true);
    expect(parsePairingLink(link)).toEqual(info);
    expect(parsePairingLink(`  ${link}\n`)).toEqual(info);
    expect(isValidCredentials(parsePairingLink(link))).toBe(true);
  });

  it("rejects links that are wrong or incomplete", () => {
    const link = encodePairingLink(info);
    expect(parsePairingLink("https://example.com/?v=1")).toBeNull();
    expect(parsePairingLink(link.replace("v=1", "v=9"))).toBeNull();
    expect(parsePairingLink(link.replace(/&k=[^&]+/, "&k=short"))).toBeNull();
    expect(parsePairingLink(link.replace("p=8099", "p=70000"))).toBeNull();
    expect(parsePairingLink(link.replace(/&h=[^&]+/, "&h=bad%20host"))).toBeNull();
    expect(parsePairingLink(link.replace(/&d=[^&]+/, "&d=x"))).toBeNull();
    expect(parsePairingLink(link.replace(/&h=[^&]+/, "&h="))).toBeNull();
  });

  it("validates stored credentials", () => {
    expect(isValidCredentials(info)).toBe(true);
    expect(isValidCredentials({ ...info, port: "8099" })).toBe(false);
    expect(isValidCredentials({ ...info, hosts: [] })).toBe(false);
    expect(isValidCredentials(null)).toBe(false);
  });

  it("carries the relay and the screen mark when there are any (milestone 6)", () => {
    const relay = { url: "https://homeradar-relay.juan.workers.dev", relayId: randomId(random, 16) };
    const remote: PairingInfo = { ...info, relay, screen: true };
    const link = encodePairingLink(remote);
    expect(parsePairingLink(link)).toEqual(remote);
    expect(isValidCredentials(remote)).toBe(true);
    // A broken relay part is dropped; the pairing still works at home.
    expect(parsePairingLink(link.replace(/&r=[^&]+/, "&r=http%3A%2F%2Fevil.example.com"))).toEqual({ ...info, screen: true });
    expect(isValidCredentials({ ...info, relay: { url: "ftp://x", relayId: relay.relayId } })).toBe(false);
    expect(relaySocketUrl(relay)).toBe(`wss://homeradar-relay.juan.workers.dev/phone/${relay.relayId}`);
  });

  it("accepts https relays, and plain http only on this computer", () => {
    expect(normalizeRelayUrl(" https://HomeRadar-Relay.juan.workers.dev/ ")).toBe("https://homeradar-relay.juan.workers.dev");
    expect(normalizeRelayUrl("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(normalizeRelayUrl("http://localhost:8787")).toBe("http://localhost:8787");
    expect(normalizeRelayUrl("http://relay.example.com")).toBeNull();
    expect(normalizeRelayUrl("https://relay.example.com/some/path")).toBeNull();
    expect(normalizeRelayUrl("https://relay.example.com:99999")).toBeNull();
    expect(normalizeRelayUrl("https://bad host")).toBeNull();
    expect(relaySocketUrl({ url: "http://127.0.0.1:8787", relayId: "abcdefgh" })).toBe("ws://127.0.0.1:8787/phone/abcdefgh");
  });
});
