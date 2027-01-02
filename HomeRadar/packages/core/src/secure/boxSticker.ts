import { decodeExact } from "./approval";
import { toBase64Url, fromBase64Url } from "./encoding";

/**
 * The sticker on a kit's room box:
 *
 *   homeradar://box?v=1&m=<hardware address, 12 hex digits>&k=<its key>
 *
 * The key is the box's own ESPHome encryption key, made when the box was. It
 * never changes, so the sticker is a key to that box: whoever has both it and
 * the home's Wi-Fi can read the box.
 */

export const BOX_STICKER_PREFIX = "homeradar://box";

export interface BoxSticker {
  /** 12 upper-case hex digits. */
  mac: string;
  /** base64, 32 bytes: how ESPHome writes keys. */
  key: string;
}

const toBase64 = (bytes: Uint8Array): string => toBase64Url(bytes).replace(/-/g, "+").replace(/_/g, "/").padEnd(44, "=");

export function encodeBoxSticker(sticker: BoxSticker): string {
  return `${BOX_STICKER_PREFIX}?v=1&m=${sticker.mac}&k=${sticker.key.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function isBoxSticker(text: string): boolean {
  return text.trim().toLowerCase().startsWith(`${BOX_STICKER_PREFIX}?`);
}

/** What the sticker says, or null if the text isn't one or is damaged. */
export function parseBoxSticker(text: string): BoxSticker | null {
  const trimmed = text.trim();
  if (!isBoxSticker(trimmed)) return null;
  const params = new Map(trimmed.slice(BOX_STICKER_PREFIX.length + 1).split("&").map((part) => [part.slice(0, part.indexOf("=")), part.slice(part.indexOf("=") + 1)]));
  const mac = params.get("m")?.toUpperCase() ?? "";
  const key = params.get("k");
  if (params.get("v") !== "1" || !/^[0-9A-F]{12}$/.test(mac) || decodeExact(key, 32) === null) return null;
  return { mac, key: toBase64(fromBase64Url(key!)) };
}

/** What a kit box is called before it has a room: "Room Box a1b2c3", as on its sticker. */
export function boxStickerName(mac: string): string {
  return `Room Box ${mac.slice(-6).toLowerCase()}`;
}
