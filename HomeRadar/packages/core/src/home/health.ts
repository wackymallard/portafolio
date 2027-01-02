import { parseHaTime, radarHealthEntityIds } from "./discovery";
import type { HaState } from "./discovery";
import type { BridgeRadar } from "./types";

/**
 * How a HomeRadar room box (ESP32 + LD2450, see esphome/homeradar-room.yaml)
 * is doing, worked out from what Home Assistant already has. Boxes running
 * someone's own ESPHome YAML may lack the diagnostic sensors: anything
 * missing is simply not shown, never counted as a fault.
 */

/** Tune these once real hardware is in. */
export const ROOM_BOX_LIMITS = {
  /** ESPHome's ld2450 component needs this radar firmware or later. */
  minRadarFirmware: "V2.02.23090617",
  /** Wi-Fi signal at or above this is "good". */
  wifiGoodDbm: -67,
  /** At or above this (and below good) is "fair"; below it is "weak". */
  wifiFairDbm: -80,
} as const;

export type WifiQuality = "good" | "fair" | "weak";

export type RadarWarning =
  | { kind: "no_area" }
  | { kind: "old_firmware"; version: string }
  | { kind: "radar_bluetooth_on" }
  | { kind: "no_bluetooth_heard" }
  | { kind: "weak_wifi"; dbm: number };

export interface RadarHealth {
  /** The radar prefix, e.g. "sensor.kitchen_radar". */
  id: string;
  state: "working" | "offline" | "radar_not_answering";
  /** Epoch ms the box went offline, only when offline. */
  offlineSince: number | null;
  /** Target readings Home Assistant got in the last minute, per second, one decimal. */
  readingsPerSecond: number;
  lastSeenSomeoneAt: number | null;
  wifi: { dbm: number; quality: WifiQuality } | null;
  /** Bluetooth advertisements the box heard in the last minute; null when it doesn't report them. */
  bluetoothHeard: number | null;
  firmware: string | null;
  warnings: RadarWarning[];
}

export interface RadarHealthInput {
  radar: BridgeRadar;
  getState: (entityId: string) => HaState | undefined;
  /** Target sensor updates in the last 60 s: one per target per radar frame that changed, so about 4 a second per person in view and 0 in an empty room. */
  readingsLastMinute: number;
  lastSeenSomeoneAt: number | null;
}

const UNAVAILABLE = "unavailable";

function numberState(s: HaState | undefined): number | null {
  const text = s?.state.trim();
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

function parseFirmware(version: string): number[] | null {
  const match = /^v?(\d+(?:\.\d+)*)$/i.exec(version.trim());
  return match ? match[1]!.split(".").map(Number) : null;
}

/** < 0, 0, > 0 like a comparator; null when either side doesn't parse. Accepts an optional leading "V". */
export function compareRadarFirmware(a: string, b: string): number | null {
  const pa = parseFirmware(a);
  const pb = parseFirmware(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** The target sensors a radar actually has: each target's xy sensor, else its x and y. */
function targetStates(prefix: string, getState: (entityId: string) => HaState | undefined): HaState[] {
  const found: HaState[] = [];
  for (let n = 1; n <= 3; n++) {
    const xy = getState(`${prefix}_target_${n}_xy`);
    if (xy) {
      found.push(xy);
      continue;
    }
    for (const axis of ["x", "y"]) {
      const s = getState(`${prefix}_target_${n}_${axis}`);
      if (s) found.push(s);
    }
  }
  return found;
}

export function radarHealth(input: RadarHealthInput): RadarHealth {
  const { radar, getState } = input;
  const ids = radarHealthEntityIds(radar.id);

  const targets = targetStates(radar.id, getState);
  const offline = targets.length === 0 || targets.every((s) => s.state === UNAVAILABLE);
  let offlineSince: number | null = null;
  if (offline) {
    for (const s of targets) {
      const t = parseHaTime(s.last_changed);
      if (t !== null && (offlineSince === null || t > offlineSince)) offlineSince = t;
    }
  }
  const linkOff = getState(ids.link)?.state === "off";

  const dbm = numberState(getState(ids.wifi));
  const wifi =
    dbm === null
      ? null
      : { dbm, quality: (dbm >= ROOM_BOX_LIMITS.wifiGoodDbm ? "good" : dbm >= ROOM_BOX_LIMITS.wifiFairDbm ? "fair" : "weak") as WifiQuality };
  const bluetoothHeard = numberState(getState(ids.bluetoothHeard));
  const firmwareText = getState(ids.firmware)?.state.trim() ?? "";
  const firmwareCompared = compareRadarFirmware(firmwareText, ROOM_BOX_LIMITS.minRadarFirmware);
  const firmware = firmwareCompared === null ? null : firmwareText;

  const warnings: RadarWarning[] = [];
  if (!radar.areaId) warnings.push({ kind: "no_area" });
  if (firmware !== null && firmwareCompared! < 0) warnings.push({ kind: "old_firmware", version: firmware });
  if (getState(ids.radarBluetooth)?.state === "on") warnings.push({ kind: "radar_bluetooth_on" });
  if (bluetoothHeard === 0) warnings.push({ kind: "no_bluetooth_heard" });
  if (wifi?.quality === "weak") warnings.push({ kind: "weak_wifi", dbm: wifi.dbm });

  return {
    id: radar.id,
    state: offline ? "offline" : linkOff ? "radar_not_answering" : "working",
    offlineSince,
    readingsPerSecond: Math.round((input.readingsLastMinute / 60) * 10) / 10,
    lastSeenSomeoneAt: input.lastSeenSomeoneAt,
    wifi,
    bluetoothHeard,
    firmware,
    warnings,
  };
}
