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

export interface SetupState {
  boxes: { id: string; name: string; room: string; host: string; status: SetupBoxStatus }[];
  /** Boxes announcing themselves on the network that aren't added yet. */
  found: { name: string; address: string }[];
  people: { id: string; name: string; color: string; hasKey: boolean; room: string | null; heardBy: { name: string; rssi: number }[] }[];
  devices: { id: string; label: string; screen: boolean; owner: boolean; you: boolean; lastSeenAt: number | null }[];
  /** Phones asking to pair, with the 6 digits they show. */
  requests: { id: string; label: string; code: string }[];
  /** Null when this bridge can't get keys over Bluetooth. */
  capture: PhoneKeyCapture | "idle" | null;
}

export type SetupAction =
  | { do: "add_box"; address: string; key: string; room: string }
  | { do: "remove_box"; id: string }
  | { do: "add_phone_key"; name: string; key: string }
  | { do: "remove_person"; id: string }
  | { do: "approve"; id: string }
  | { do: "deny"; id: string }
  | { do: "remove_device"; id: string }
  | { do: "set_owner"; id: string; owner: boolean }
  | { do: "capture_start"; name: string }
  | { do: "capture_cancel" };

const ACTION_FIELDS: Record<SetupAction["do"], readonly string[]> = {
  add_box: ["address", "key", "room"],
  remove_box: ["id"],
  add_phone_key: ["name", "key"],
  remove_person: ["id"],
  approve: ["id"],
  deny: ["id"],
  remove_device: ["id"],
  set_owner: ["id"],
  capture_start: ["name"],
  capture_cancel: [],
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
const STAGES = new Set<unknown>(["starting", "waiting", "done", "failed"]);

export function isSetupState(v: unknown): v is SetupState {
  if (!isObject(v)) return false;
  const capture = v.capture;
  return (
    listOf(v.boxes, (b) => isText(b.id) && isText(b.name) && isText(b.room) && isText(b.host) && BOX_STATUSES.has(b.status)) &&
    listOf(v.found, (b) => isText(b.name) && isText(b.address)) &&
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
