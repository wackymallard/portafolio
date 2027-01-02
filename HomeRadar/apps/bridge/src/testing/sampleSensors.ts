import { radarHealthEntityIds, type HaDeviceEntry, type HaEntityEntry, type Point } from "@homeradar/core";
import type { FakeState } from "./fakeHomeAssistant";
import { radarPrefix, type SampleRadar } from "./sampleHome";

/**
 * The sample house's radars as Home Assistant sees HomeRadar room boxes
 * (esphome/homeradar-room.yaml): an "x,y" text sensor per target plus the
 * box's diagnostics. A few are set up wrong on purpose, so the setup page's
 * Room sensors card has something to warn about.
 */

export interface SampleSensorOptions {
  /** devices that keep the old _x/_y sensors and have no diagnostics (someone's own YAML) */
  legacy: string[];
  /** devices whose Home Assistant device has no area */
  noArea: string[];
  /** devices with radar firmware V1.02.22062416 and Radar Bluetooth on */
  oldFirmware: string[];
}

export const SAMPLE_SENSOR_OPTIONS: SampleSensorOptions = {
  legacy: ["office-radar"],
  noArea: ["loft-radar"],
  oldFirmware: ["bedroom-radar"],
};

export function sampleSensorSetup(
  radars: SampleRadar[],
  options: SampleSensorOptions,
): { states: Record<string, FakeState>; entities: HaEntityEntry[]; devices: HaDeviceEntry[] } {
  const states: Record<string, FakeState> = {};
  const entities: HaEntityEntry[] = [];
  const devices: HaDeviceEntry[] = [];
  for (const radar of radars) {
    const prefix = radarPrefix(radar);
    const legacy = options.legacy.includes(radar.device);
    for (let n = 1; n <= 3; n += 1) {
      if (legacy) {
        states[`${prefix}_target_${n}_x`] = { state: "0", attributes: { friendly_name: `${radar.device} Target ${n} X`, unit_of_measurement: "mm" } };
        states[`${prefix}_target_${n}_y`] = { state: "0", attributes: { friendly_name: `${radar.device} Target ${n} Y`, unit_of_measurement: "mm" } };
      } else {
        states[`${prefix}_target_${n}_xy`] = { state: "NA", attributes: { friendly_name: `${radar.device} Target ${n} XY` } };
      }
    }
    entities.push({ entity_id: `${prefix}_target_1_${legacy ? "x" : "xy"}`, platform: "esphome", device_id: radar.device });
    devices.push({ id: radar.device, name: radar.device, area_id: options.noArea.includes(radar.device) ? null : radar.areaId });
    if (legacy) continue;

    const old = options.oldFirmware.includes(radar.device);
    const ids = radarHealthEntityIds(prefix);
    states[ids.link] = { state: "on", attributes: { friendly_name: `${radar.device} Radar Link` } };
    states[ids.firmware] = { state: old ? "V1.02.22062416" : "V2.02.23090617", attributes: { friendly_name: `${radar.device} Radar Firmware` } };
    states[ids.wifi] = { state: "-58", attributes: { friendly_name: `${radar.device} WiFi Signal`, unit_of_measurement: "dBm" } };
    states[ids.bluetoothHeard] = { state: "37", attributes: { friendly_name: `${radar.device} Bluetooth Heard`, unit_of_measurement: "/min" } };
    states[ids.radarBluetooth] = { state: old ? "on" : "off", attributes: { friendly_name: `${radar.device} Radar Bluetooth` } };
  }
  return { states, entities, devices };
}

/** [entityId, state] pairs to set for one target: one xy pair, or x and y for a legacy radar. null = nobody. */
export function targetUpdates(prefix: string, n: 1 | 2 | 3, reading: Point | null, legacy: boolean): Array<[string, string]> {
  if (legacy) {
    const at = reading ?? { x: 0, y: 0 };
    return [
      [`${prefix}_target_${n}_x`, String(at.x)],
      [`${prefix}_target_${n}_y`, String(at.y)],
    ];
  }
  return [[`${prefix}_target_${n}_xy`, reading ? `${reading.x},${reading.y}` : "NA"]];
}
