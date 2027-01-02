import { describe, expect, it } from "vitest";
import { boxStickerName, encodeBoxSticker, isSetupState, parseBoxSticker, parseSetupAction } from "../index";

const KEY = "+/8CAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const LINK = "homeradar://box?v=1&m=A0B765ABF679&k=-_8CAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8";

describe("a room box's sticker", () => {
  it("carries the box's address and key", () => {
    expect(encodeBoxSticker({ mac: "A0B765ABF679", key: KEY })).toBe(LINK);
    expect(parseBoxSticker(` ${LINK} `)).toEqual({ mac: "A0B765ABF679", key: KEY });
    expect(parseBoxSticker(LINK.replace("A0B765ABF679", "a0b765abf679"))?.mac).toBe("A0B765ABF679");
    expect(boxStickerName("A0B765ABF679")).toBe("Room Box abf679");
  });

  it("is refused when it's something else or damaged", () => {
    for (const text of ["", "https://example.com", "homeradar://setup?v=1&b=x", "homeradar://box?", LINK.replace("v=1", "v=2"), LINK.slice(0, -2), `${LINK}AA`, LINK.replace("A0B7", "ZZZZ")]) {
      expect(parseBoxSticker(text), text).toBeNull();
    }
  });
});

describe("setup messages for kit boxes", () => {
  it("keeps only an action's own fields", () => {
    const action = { do: "add_kit_box", mac: "A0B765ABF679", key: KEY, room: "Kitchen", ssid: "Home", password: "password" };
    expect(parseSetupAction({ ...action, extra: 1 })).toEqual(action);
    expect(parseSetupAction({ ...action, password: undefined })).toBeNull();
    expect(parseSetupAction({ do: "update_box", id: "a" })).toEqual({ do: "update_box", id: "a" });
  });

  it("checks what the bridge says", () => {
    const box = { id: "a", name: "A", room: "Kitchen", host: "h", status: "connected", version: "1.0.0", update: { version: "1.1.0", stage: "sending", percent: 40, message: null } };
    const state = { kit: null, boxes: [box], found: [{ name: "x", address: "h:1", kit: true }], join: { stage: "looking", name: "x", message: null }, people: [], devices: [], requests: [], capture: null };
    expect(isSetupState(state)).toBe(true);
    expect(isSetupState({ ...state, join: null, boxes: [{ ...box, version: null, update: null }] })).toBe(true);
    expect(isSetupState({ ...state, join: { stage: "nope", name: "x", message: null } })).toBe(false);
    expect(isSetupState({ ...state, boxes: [{ ...box, update: { ...box.update, percent: "40" } }] })).toBe(false);
  });
});
