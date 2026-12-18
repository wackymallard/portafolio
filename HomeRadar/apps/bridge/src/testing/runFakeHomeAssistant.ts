import type { HaDeviceEntry, HaEntityEntry } from "@homeradar/core";
import { startFakeHomeAssistant, type FakeState } from "./fakeHomeAssistant";
import { SAMPLE_RADARS, SAMPLE_ROOMS, juanAt, radarPrefix, radarReading, roomAt } from "./sampleHome";

/**
 * A pretend Home Assistant for trying HomeRadar without your real one:
 *
 *   pnpm --filter @homeradar/bridge fake-ha
 *
 * then start the bridge with HA_URL=http://127.0.0.1:8124 and HA_TOKEN=fake-token.
 *
 * It plays the sample house in docs/sample-plan.png: four rooms with an
 * LD2450 radar each, and "Juan" walking between them. His phone's Bermuda
 * room follows a few seconds late, like the real thing; the radars see him
 * straight away, in millimetres.
 */

const token = process.env.FAKE_HA_TOKEN ?? "fake-token";
const port = Number(process.env.FAKE_HA_PORT ?? 8124);
/** Bermuda takes a few seconds to notice a new room. */
const BERMUDA_LAG_MS = 4_000;

const areas = SAMPLE_ROOMS.filter((r) => r.areaId).map((r) => ({ area_id: r.areaId!, name: r.name }));
const areaName = new Map(areas.map((a) => [a.area_id, a.name]));

const states: Record<string, FakeState> = {
  "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } },
};
const entities: HaEntityEntry[] = [{ entity_id: "sensor.juan_phone_area", platform: "bermuda" }];
const devices: HaDeviceEntry[] = [];
for (const radar of SAMPLE_RADARS) {
  const prefix = radarPrefix(radar);
  for (let n = 1; n <= 3; n += 1) {
    states[`${prefix}_target_${n}_x`] = { state: "0", attributes: { friendly_name: `${radar.device} Target ${n} X`, unit_of_measurement: "mm" } };
    states[`${prefix}_target_${n}_y`] = { state: "0", attributes: { friendly_name: `${radar.device} Target ${n} Y`, unit_of_measurement: "mm" } };
  }
  entities.push({ entity_id: `${prefix}_target_1_x`, platform: "esphome", device_id: radar.device });
  devices.push({ id: radar.device, name: radar.device, area_id: radar.areaId });
}

const ha = await startFakeHomeAssistant({ token, port, states, areas, entities, devices });

console.log(`Fake Home Assistant on http://127.0.0.1:${ha.port} (token "${token}")`);
console.log(`Rooms: ${areas.map((a) => a.name).join(", ")}. Radars: ${SAMPLE_RADARS.map((r) => radarPrefix(r)).join(", ")}`);

const start = Date.now();
const noise = () => Math.random() * 2 - 1;
let reportedArea = "kitchen";
let seenArea = "kitchen";
let seenSince = start;
const lastReading = new Map<string, string>();

function tick(): void {
  const now = Date.now();
  const juan = juanAt((now - start) / 1000);

  // Bermuda: the room he's been in for a few seconds (a doorway gap keeps the last one).
  const area = roomAt(juan)?.areaId;
  if (area && area !== seenArea) {
    seenArea = area;
    seenSince = now;
  }
  if (seenArea !== reportedArea && now - seenSince >= BERMUDA_LAG_MS) {
    reportedArea = seenArea;
    ha.setState("sensor.juan_phone_area", areaName.get(reportedArea) ?? "unknown");
    console.log(`Juan's phone → ${areaName.get(reportedArea)}`);
  }

  // Radars: target 1 is Juan when the radar can see him, otherwise 0, 0 (nobody).
  for (const radar of SAMPLE_RADARS) {
    const reading = radarReading(radar, juan, noise) ?? { x: 0, y: 0 };
    const key = `${reading.x},${reading.y}`;
    if (lastReading.get(radar.device) === key) continue;
    lastReading.set(radar.device, key);
    const prefix = radarPrefix(radar);
    ha.setState(`${prefix}_target_1_x`, String(reading.x));
    ha.setState(`${prefix}_target_1_y`, String(reading.y));
  }
}

tick();
setInterval(tick, 250);

process.on("SIGINT", () => void ha.close().then(() => process.exit(0)));
process.on("SIGTERM", () => void ha.close().then(() => process.exit(0)));
