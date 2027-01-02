import { describe, expect, it } from "vitest";
import { addressMatchesKey, parsePhoneKey, PhoneMatcher } from "./key";
import { PHONE_ROOM_LIMITS, PhoneRoomPicker } from "./rooms";

/** The Bluetooth Core spec's own sample (Vol 3 Part H, D.7): this key and address belong together. */
const SPEC_KEY = "ec0234a357c8ad05341010a60a397d9b";
const SPEC_ADDRESS = 0x7081940dfbaan;

describe("phone keys", () => {
  it("recognises the Bluetooth spec's sample address, and no other", () => {
    expect(addressMatchesKey(SPEC_ADDRESS, SPEC_KEY)).toBe(true);
    expect(addressMatchesKey(SPEC_ADDRESS + 1n, SPEC_KEY)).toBe(false);
    expect(addressMatchesKey(SPEC_ADDRESS, "00".repeat(16))).toBe(false);
    // The same bits but not a resolvable private address.
    expect(addressMatchesKey(SPEC_ADDRESS | (1n << 47n), SPEC_KEY)).toBe(false);
  });

  it("reads keys from a Mac's Keychain (base64, back to front) and as hex", () => {
    const fromMac = Buffer.from(SPEC_KEY, "hex").reverse().toString("base64");
    expect(parsePhoneKey(` ${fromMac}\n`)).toBe(SPEC_KEY);
    expect(parsePhoneKey(SPEC_KEY.toUpperCase())).toBe(SPEC_KEY);
    expect(parsePhoneKey(`irk:${SPEC_KEY}`)).toBe(SPEC_KEY);
    for (const bad of ["", "hello", "ec02", "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="]) expect(parsePhoneKey(bad)).toBeNull();
  });

  it("finds whose phone it is, after keys change too, without growing forever", () => {
    const matcher = new PhoneMatcher(10);
    expect(matcher.match(SPEC_ADDRESS)).toBeNull();
    matcher.setPhones([{ personId: "sam", key: "11".repeat(16) }, { personId: "juan", key: SPEC_KEY }]);
    expect(matcher.match(SPEC_ADDRESS)).toBe("juan");
    for (let i = 0n; i < 50n; i++) matcher.match(i);
    expect(matcher.match(SPEC_ADDRESS)).toBe("juan");
  });
});

describe("PhoneRoomPicker", () => {
  const rooms: Record<string, string> = { k: "Kitchen", l: "Living Room", l2: "Living Room" };
  const roomOf = (id: string) => rooms[id];
  /** Hears each box once a second and asks each second; returns the last answer. */
  function run(picker: PhoneRoomPicker, from: number, seconds: number, strengths: Record<string, number>): string {
    let answer = "";
    for (let s = 0; s < seconds; s++) {
      const now = from + s * 1_000;
      for (const [box, rssi] of Object.entries(strengths)) picker.hear(box, rssi, now);
      answer = picker.room(now, roomOf);
    }
    return answer;
  }

  it("picks the room that hears the phone best, once it's sure", () => {
    const picker = new PhoneRoomPicker(0);
    expect(run(picker, 0, 12, { k: -55, l: -75 })).toBe("unknown");
    expect(run(picker, 12_000, 2, { k: -55, l: -75 })).toBe("Kitchen");
  });

  it("stays put for a small difference, a short burst or a room's second box", () => {
    const picker = new PhoneRoomPicker(0);
    run(picker, 0, 20, { l: -60, k: -75 });
    expect(run(picker, 20_000, 30, { l: -62, k: -59 })).toBe("Living Room");
    run(picker, 50_000, 15, { l: -60, k: -75 });
    picker.hear("k", -40, 65_000);
    expect(run(picker, 65_000, 10, { l: -60, k: -75 })).toBe("Living Room");
    expect(run(picker, 75_000, 20, { l: -85, l2: -55, k: -65 })).toBe("Living Room");
  });

  it("keeps a quiet phone where it was, then calls it not home", () => {
    const picker = new PhoneRoomPicker(0);
    run(picker, 0, 20, { k: -55 });
    expect(picker.room(19_000 + PHONE_ROOM_LIMITS.awayMs - 1, roomOf)).toBe("Kitchen");
    expect(picker.room(19_000 + PHONE_ROOM_LIMITS.awayMs, roomOf)).toBe("not_home");
    // Coming home again works like the first time.
    expect(run(picker, 300_000, 14, { l: -60 })).toBe("Living Room");
  });

  it("calls a phone never heard not home after a while, and ignores a radio's \"no reading\"", () => {
    const picker = new PhoneRoomPicker(0);
    for (const bad of [0, 127, -128, NaN]) picker.hear("k", bad, 1_000);
    expect(picker.room(1_000, roomOf)).toBe("unknown");
    expect(picker.room(PHONE_ROOM_LIMITS.awayMs, roomOf)).toBe("not_home");
  });

  it("follows a noisy, patchy phone between rooms without flickering", () => {
    const boxes = { k: 0, l: 7 }; // metres along a hallway
    // Two minutes by each box, walking over in 8 s. Then back.
    const at = (s: number) => (s < 120 ? 0.5 : s < 128 ? 0.5 + ((s - 120) / 8) * 6 : s < 248 ? 6.5 : s < 256 ? 6.5 - ((s - 248) / 8) * 6 : 0.5);
    const walk = (seed: number) => {
      const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
      const noise = () => (random() + random() + random() - 1.5) * 12; // about ±6 dB
      const picker = new PhoneRoomPicker(0);
      const changes: [number, string][] = [];
      let last = "unknown";
      for (let s = 0; s < 360; s++) {
        for (const [box, x] of Object.entries(boxes)) {
          // A locked phone: each box hears about one in three.
          if (random() < 0.35) picker.hear(box, Math.round(-55 - 30 * Math.log10(Math.max(0.5, Math.abs(at(s) - x))) + noise()), s * 1_000);
        }
        const room = picker.room(s * 1_000, roomOf);
        if (room !== last) changes.push([s, room]);
        last = room;
      }
      return changes;
    };
    const walks = Array.from({ length: 300 }, (_, i) => walk(i * 7_919 + 1));
    const right = walks.filter((c) => c.map(([, room]) => room).join() === "Kitchen,Living Room,Kitchen");
    expect(right.length).toBeGreaterThanOrEqual(297);
    // Seconds from setting off (8 s of walking) to the new room showing.
    const delays = right.map((c) => c[1]![0] - 120).sort((a, b) => a - b);
    expect(delays[Math.floor(delays.length / 2)]).toBeLessThanOrEqual(22);
    expect(delays[Math.floor(delays.length * 0.95)]).toBeLessThanOrEqual(25);
    expect(delays.at(-1)).toBeLessThanOrEqual(45);
  });
});
