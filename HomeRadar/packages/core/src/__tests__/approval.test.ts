import { describe, expect, it } from "vitest";
import { PairRequestError, pairRequestMessage, requestPairing, type WebSocketLike } from "../connection/index";
import { PROTOCOL_VERSION } from "../protocol/index";
import {
  PAIR_CODE_DIGITS,
  checkPairCommitment,
  cleanPairLabel,
  formatPairingCode,
  generateDeviceKey,
  newPairKeys,
  newPairNonce,
  openPairing,
  pairCommitment,
  pairSealKey,
  pairingCode,
  parsePairBridgeMessage,
  parsePairPhoneMessage,
  sealPairing,
  withHostFirst,
  type PairTranscript,
  type PairingInfo,
} from "../secure/index";

const random = (n: number): Uint8Array => {
  const bytes = new Uint8Array(n);
  (globalThis as unknown as { crypto: { getRandomValues(b: Uint8Array): void } }).crypto.getRandomValues(bytes);
  return bytes;
};

function exchange() {
  const phone = newPairKeys(random);
  const bridge = newPairKeys(random);
  const t: PairTranscript = {
    phonePub: phone.pub,
    bridgePub: bridge.pub,
    phoneNonce: newPairNonce(random),
    bridgeNonce: newPairNonce(random),
  };
  return { phone, bridge, t };
}

const info = (): PairingInfo => ({
  bridgeId: "bridge-123456",
  bridgeName: "Test bridge",
  hosts: ["192.168.1.20", "pi.local"],
  port: 8099,
  deviceId: "device-123456",
  key: generateDeviceKey(random),
});

describe("pairing by approval", () => {
  it("gives both sides the same 6-digit code and the same seal key", () => {
    const { phone, bridge, t } = exchange();
    const code = pairingCode(t);
    expect(code).toMatch(new RegExp(`^\\d{${PAIR_CODE_DIGITS}}$`));
    expect(formatPairingCode(code)).toMatch(/^\d{3} \d{3}$/);
    const phoneKey = pairSealKey(phone.secretKey, bridge.pub, t);
    const bridgeKey = pairSealKey(bridge.secretKey, phone.pub, t);
    expect(phoneKey).toEqual(bridgeKey);
    const details = info();
    expect(openPairing(phoneKey, sealPairing(bridgeKey, details, random))).toEqual(details);
  });

  it("gives a different code when anyone swaps a key or a nonce", () => {
    const { t } = exchange();
    const code = pairingCode(t);
    const intruder = newPairKeys(random);
    const swapped = [
      { ...t, phonePub: intruder.pub },
      { ...t, bridgePub: intruder.pub },
      { ...t, phoneNonce: newPairNonce(random) },
      { ...t, bridgeNonce: newPairNonce(random) },
    ];
    // A single 6-digit match is 1 in a million; all four matching means the inputs aren't used.
    expect(swapped.filter((s) => pairingCode(s) === code).length).toBeLessThan(2);
  });

  it("checks the bridge's commitment to its nonce", () => {
    const { t } = exchange();
    const commit = pairCommitment(t.bridgePub, t.phonePub, t.bridgeNonce);
    expect(checkPairCommitment(commit, t.bridgePub, t.phonePub, t.bridgeNonce)).toBe(true);
    // A different nonce revealed later, or a commitment made for another phone's key, fails.
    expect(checkPairCommitment(commit, t.bridgePub, t.phonePub, newPairNonce(random))).toBe(false);
    expect(checkPairCommitment(commit, t.bridgePub, newPairKeys(random).pub, t.bridgeNonce)).toBe(false);
    expect(checkPairCommitment("not base64!", t.bridgePub, t.phonePub, t.bridgeNonce)).toBe(false);
  });

  it("refuses sealed details that were changed, or sealed with another key", () => {
    const { phone, bridge, t } = exchange();
    const key = pairSealKey(bridge.secretKey, phone.pub, t);
    const sealed = sealPairing(key, info(), random);
    const flipped = sealed.c.slice(0, 10) + (sealed.c[10] === "A" ? "B" : "A") + sealed.c.slice(11);
    expect(openPairing(key, { ...sealed, c: flipped })).toBeNull();
    const other = exchange();
    expect(openPairing(pairSealKey(other.phone.secretKey, other.bridge.pub, other.t), sealed)).toBeNull();
    // A screen's details aren't accepted by a phone.
    expect(openPairing(key, sealPairing(key, { ...info(), screen: true }, random))).toBeNull();
  });

  it("parses messages strictly", () => {
    const pub = newPairKeys(random).pub;
    expect(parsePairPhoneMessage({ type: "pair_hello", protocol: 2, pub, label: "Juan's iPhone<script>" })).toEqual({
      type: "pair_hello",
      protocol: 2,
      pub,
      label: "Juan's iPhonescript",
    });
    expect(parsePairPhoneMessage({ type: "pair_hello", protocol: 2, pub: "short" })).toBeNull();
    expect(parsePairPhoneMessage({ type: "pair_nonce", nonce: newPairNonce(random) })?.type).toBe("pair_nonce");
    expect(parsePairPhoneMessage({ type: "pair_nonce", nonce: pub.slice(0, 20) })).toBeNull();
    expect(parsePairBridgeMessage({ type: "pair_denied", reason: "denied", message: "No" })?.type).toBe("pair_denied");
    expect(parsePairBridgeMessage({ type: "pair_denied", reason: "whatever" })).toBeNull();
    expect(parsePairBridgeMessage({ type: "pair_commit", pub, commit: pub })?.type).toBe("pair_commit");
  });

  it("cleans the name a phone gives itself", () => {
    expect(cleanPairLabel("  Pixel   8 Pro  ")).toBe("Pixel 8 Pro");
    expect(cleanPairLabel("<b>x</b>")).toBe("bxb");
    expect(cleanPairLabel(42)).toBe("");
    expect(cleanPairLabel("a".repeat(80))).toHaveLength(40);
  });

  it("puts the address that answered first", () => {
    expect(withHostFirst(info(), "pi.local").hosts).toEqual(["pi.local", "192.168.1.20"]);
    expect(withHostFirst(info(), "192.168.1.31").hosts).toEqual(["192.168.1.31", "192.168.1.20", "pi.local"]);
    expect(withHostFirst(info(), "bad host!").hosts).toEqual(["192.168.1.20", "pi.local"]);
  });
});

describe("asking a bridge to pair", () => {
  class Socket implements WebSocketLike {
    sent: string[] = [];
    onopen: WebSocketLike["onopen"] = null;
    onmessage: WebSocketLike["onmessage"] = null;
    onclose: WebSocketLike["onclose"] = null;
    onerror: WebSocketLike["onerror"] = null;
    send(data: string) {
      this.sent.push(data);
    }
    close() {}
  }

  function ask() {
    const socket = new Socket();
    const request = requestPairing({ host: "192.168.1.20", port: 8099, socketFactory: () => socket, random, onCode: () => {} });
    return { socket, request };
  }

  it("says an older bridge can't pair this way when it hangs up after its greeting", async () => {
    const { socket, request } = ask();
    socket.onopen?.({});
    expect(JSON.parse(socket.sent[0]!).type).toBe("pair_hello");
    socket.onmessage?.({ data: JSON.stringify({ type: "challenge", protocol: PROTOCOL_VERSION, bridgeId: "b", nonce: "n" }) });
    socket.onerror?.({});
    socket.onclose?.({ code: 1006 });
    const error = await request.result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PairRequestError);
    expect((error as PairRequestError).code).toBe("protocol");
    expect((error as PairRequestError).message).toMatch(/QR code/);
  });

  it("says the bridge couldn't be reached when nothing answers", async () => {
    const { socket, request } = ask();
    socket.onerror?.({});
    socket.onclose?.({ code: 1006 });
    const error = (await request.result.catch((e: unknown) => e)) as PairRequestError;
    expect(error.code).toBe("unreachable");
    expect(error.message).toBe(pairRequestMessage("unreachable"));
  });
});
