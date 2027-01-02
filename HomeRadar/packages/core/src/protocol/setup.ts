/**
 * Setting up a standalone bridge from an owner's phone (the kit, which has no
 * screen for a setup page). Keys only go to the bridge: what it sends back
 * says whether someone has one, never what it is.
 */

export type SetupBoxStatus = "connected" | "connecting" | "unreachable" | "wrong_key";

/** Getting a phone's Bluetooth key by pairing it with the bridge. */
export interface PhoneKeyCapture {
  stage: "starting" | "waiting" | "done" | "failed";
  /** Whose phone it is. */
  name: string;
  /** What to tap in the phone's Bluetooth settings, e.g. "HomeRadar 4821". */
  deviceName: string | null;
  /** Why it failed. */
  message: string | null;
}

/** A kit box being given its Wi-Fi and added (add_kit_box). */
export interface BoxJoin {
  stage: "looking" | "joining" | "connecting" | "done" | "failed";
  /** What its sticker calls it. */
  name: string;
  /** Why it failed. */
  message: string | null;
}

/** A newer program for a kit box. */
export interface BoxUpdate {
  version: string;
  stage: "available" | "sending" | "restarting" | "failed";
  /** How much of it is sent, 0 to 100. */
  percent: number;
  /** Why it failed. */
  message: string | null;
}

/** A kit's Raspberry Pi: how it's connected, and its own updates. */
export interface KitStatus {
  wifi: {
    /** "own": nothing to join yet, so phones join the Pi's own Wi-Fi. */
    mode: "cable" | "wifi" | "own" | "offline";
    /** The Wi-Fi it's on. */
    ssid: string | null;
    networks: { ssid: string; signal: number; secure: boolean }[];
    join: { stage: "joining" | "done" | "failed"; ssid: string; message: string | null } | null;
  };
  update: {
    version: string | null;
    /** This card knows where to get updates. */
    can: boolean;
    available: string | null;
    /** "trying": a new version is running for the first time, and is kept only if it works. */
    stage: "idle" | "downloading" | "restarting" | "trying" | "failed";
    percent: number;
    message: string | null;
  };
}

export interface SetupState {
  /** Null for a bridge that isn't on a kit's card. */
  kit: KitStatus | null;
  boxes: { id: string; name: string; room: string; host: string; status: SetupBoxStatus; version: string | null; update: BoxUpdate | null }[];
  /** Boxes announcing themselves on the network that aren't added yet. A kit box is added with its sticker. */
  found: { name: string; address: string; kit: boolean }[];
  join: BoxJoin | null;
  people: { id: string; name: string; color: string; hasKey: boolean; room: string | null; heardBy: { name: string; rssi: number }[] }[];
  devices: { id: string; label: string; screen: boolean; owner: boolean; you: boolean; lastSeenAt: number | null }[];
  /** Phones asking to pair, with the 6 digits they show. */
  requests: { id: string; label: string; code: string }[];
  /** Null when this bridge can't get keys over Bluetooth. */
  capture: PhoneKeyCapture | "idle" | null;
}

export type SetupAction =
  | { do: "add_box"; address: string; key: string; room: string }
  /** A kit box, from its sticker. Without a Wi-Fi name it has to be on the Wi-Fi already. */
  | { do: "add_kit_box"; mac: string; key: string; room: string; ssid: string; password: string }
  /** Stops adding a kit box, or clears away how it went. */
  | { do: "add_kit_box_cancel" }
  | { do: "update_box"; id: string }
  | { do: "remove_box"; id: string }
  | { do: "add_phone_key"; name: string; key: string }
  | { do: "remove_person"; id: string }
  | { do: "approve"; id: string }
  | { do: "deny"; id: string }
  | { do: "remove_device"; id: string }
  | { do: "set_owner"; id: string; owner: boolean }
  | { do: "capture_start"; name: string }
  | { do: "capture_cancel" }
  | { do: "wifi_join"; ssid: string; password: string }
  /** Clears away how joining the Wi-Fi went. */
  | { do: "wifi_clear" }
  | { do: "kit_update_check" }
  | { do: "kit_update" };

const ACTION_FIELDS: Record<SetupAction["do"], readonly string[]> = {
  add_box: ["address", "key", "room"],
  add_kit_box: ["mac", "key", "room", "ssid", "password"],
  add_kit_box_cancel: [],
  update_box: ["id"],
  remove_box: ["id"],
  add_phone_key: ["name", "key"],
  remove_person: ["id"],
  approve: ["id"],
  deny: ["id"],
  remove_device: ["id"],
  set_owner: ["id"],
  capture_start: ["name"],
  capture_cancel: [],
  wifi_join: ["ssid", "password"],
  wifi_clear: [],
  kit_update_check: [],
  kit_update: [],
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown, max = 300): v is string => typeof v === "string" && v.length <= max;
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const listOf = (v: unknown, check: (x: Record<string, unknown>) => boolean): boolean => Array.isArray(v) && v.length <= 200 && v.every((x) => isObject(x) && check(x));

/** An action with only the fields it should have, or null. */
export function parseSetupAction(value: unknown): SetupAction | null {
  if (!isObject(value) || typeof value.do !== "string" || !Object.hasOwn(ACTION_FIELDS, value.do)) return null;
  const action: Record<string, unknown> = { do: value.do };
  for (const field of ACTION_FIELDS[value.do as SetupAction["do"]]) {
    if (!isText(value[field])) return null;
    action[field] = value[field];
  }
  if (value.do === "set_owner") {
    if (typeof value.owner !== "boolean") return null;
    action.owner = value.owner;
  }
  return action as SetupAction;
}

const BOX_STATUSES = new Set<unknown>(["connected", "connecting", "unreachable", "wrong_key"]);
const JOIN_STAGES = new Set<unknown>(["looking", "joining", "connecting", "done", "failed"]);
const UPDATE_STAGES = new Set<unknown>(["available", "sending", "restarting", "failed"]);
const STAGES = new Set<unknown>(["starting", "waiting", "done", "failed"]);

const isBoxUpdate = (v: unknown): boolean =>
  isObject(v) && isText(v.version) && UPDATE_STAGES.has(v.stage) && isNumber(v.percent) && (v.message === null || isText(v.message));

const WIFI_MODES = new Set<unknown>(["cable", "wifi", "own", "offline"]);
const WIFI_STAGES = new Set<unknown>(["joining", "done", "failed"]);
const KIT_STAGES = new Set<unknown>(["idle", "downloading", "restarting", "trying", "failed"]);
const isTextOrNull = (v: unknown): boolean => v === null || isText(v);

export function isKitStatus(v: unknown): v is KitStatus {
  if (!isObject(v) || !isObject(v.wifi) || !isObject(v.update)) return false;
  const { wifi, update } = v;
  return (
    WIFI_MODES.has(wifi.mode) &&
    isTextOrNull(wifi.ssid) &&
    listOf(wifi.networks, (n) => isText(n.ssid) && isNumber(n.signal) && typeof n.secure === "boolean") &&
    (wifi.join === null || (isObject(wifi.join) && WIFI_STAGES.has(wifi.join.stage) && isText(wifi.join.ssid) && isTextOrNull(wifi.join.message))) &&
    isTextOrNull(update.version) &&
    typeof update.can === "boolean" &&
    isTextOrNull(update.available) &&
    KIT_STAGES.has(update.stage) &&
    isNumber(update.percent) &&
    isTextOrNull(update.message)
  );
}

export function isSetupState(v: unknown): v is SetupState {
  if (!isObject(v)) return false;
  const capture = v.capture;
  return (
    (v.kit === null || isKitStatus(v.kit)) &&
    listOf(
      v.boxes,
      (b) =>
        isText(b.id) &&
        isText(b.name) &&
        isText(b.room) &&
        isText(b.host) &&
        BOX_STATUSES.has(b.status) &&
        (b.version === null || isText(b.version)) &&
        (b.update === null || isBoxUpdate(b.update)),
    ) &&
    listOf(v.found, (b) => isText(b.name) && isText(b.address) && typeof b.kit === "boolean") &&
    (v.join === null || (isObject(v.join) && JOIN_STAGES.has(v.join.stage) && isText(v.join.name) && (v.join.message === null || isText(v.join.message)))) &&
    listOf(
      v.people,
      (p) =>
        isText(p.id) &&
        isText(p.name) &&
        isText(p.color) &&
        typeof p.hasKey === "boolean" &&
        (p.room === null || isText(p.room)) &&
        listOf(p.heardBy, (h) => isText(h.name) && isNumber(h.rssi)),
    ) &&
    listOf(
      v.devices,
      (d) =>
        isText(d.id) &&
        isText(d.label) &&
        typeof d.screen === "boolean" &&
        typeof d.owner === "boolean" &&
        typeof d.you === "boolean" &&
        (d.lastSeenAt === null || isNumber(d.lastSeenAt)),
    ) &&
    listOf(v.requests, (r) => isText(r.id) && isText(r.label) && typeof r.code === "string" && /^\d{6}$/.test(r.code)) &&
    (capture === null ||
      capture === "idle" ||
      (isObject(capture) &&
        STAGES.has(capture.stage) &&
        isText(capture.name) &&
        (capture.deviceName === null || isText(capture.deviceName)) &&
        (capture.message === null || isText(capture.message))))
  );
}
