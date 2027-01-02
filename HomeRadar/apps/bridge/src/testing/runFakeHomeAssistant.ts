import { writeFileSync } from "node:fs";
import type { Point } from "@homeradar/core";
import { startFakeHomeAssistant } from "./fakeHomeAssistant";
import {
  RADAR_LOSES_STILL_AFTER_S,
  SAMPLE_RADARS,
  SAMPLE_ROOMS,
  dogWhereabouts,
  juanWhereabouts,
  radarPrefix,
  radarReading,
  roomAt,
  toMm,
  type Whereabouts,
} from "./sampleHome";
import { SAMPLE_SENSOR_OPTIONS, sampleSensorSetup, targetUpdates } from "./sampleSensors";

/**
 * A pretend Home Assistant for trying HomeRadar without your real one:
 *
 *   pnpm --filter @homeradar/bridge fake-ha
 *
 * then start the bridge with HA_URL=http://127.0.0.1:8124 and HA_TOKEN=fake-token.
 *
 * It plays the sample house in docs/sample-plan.png: four rooms with an
 * LD2450 radar each, "Juan" walking between them, and a dog pottering about
 * the living room. Once a loop Juan takes the stairs in the living room up to
 * a small upper floor: a loft with a radar, and a guest room without one.
 * His phone's Bermuda room follows a few seconds late, like the real thing;
 * the radars see him straight away, in millimetres, with a little noise and
 * the odd missed reading. Like a real LD2450, a radar stops seeing anyone who
 * has been still for a few seconds (Juan on the sofa).
 *
 * The radars are HomeRadar room boxes (an "x,y" sensor per target, plus Wi-Fi,
 * Bluetooth and radar diagnostics), except the office, which has someone's
 * own ESPHome YAML with x and y sensors. The loft box has no area and the
 * bedroom's radar has old firmware, so the setup page has warnings to show.
 *
 * FAKE_HA_TRUTH_FILE=/some/file.json writes where Juan and the dog really
 * are, four times a second, for automated tests.
 */

const token = process.env.FAKE_HA_TOKEN ?? "fake-token";
const port = Number(process.env.FAKE_HA_PORT ?? 8124);
/** Bermuda takes a few seconds to notice a new room. */
const BERMUDA_LAG_MS = 4_000;
/** Chance a radar misses someone it should see, per reading. */
const DROPOUT = 0.05;
const truthFile = process.env.FAKE_HA_TRUTH_FILE;

const areas = SAMPLE_ROOMS.filter((r) => r.areaId).map((r) => ({ area_id: r.areaId!, name: r.name }));
const areaName = new Map(areas.map((a) => [a.area_id, a.name]));

const sample = sampleSensorSetup(SAMPLE_RADARS, SAMPLE_SENSOR_OPTIONS);
const states = {
  "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } },
  ...sample.states,
};
const entities = [{ entity_id: "sensor.juan_phone_area", platform: "bermuda" }, ...sample.entities];
const devices = sample.devices;

const ha = await startFakeHomeAssistant({ token, port, states, areas, entities, devices });

console.log(`Fake Home Assistant on http://127.0.0.1:${ha.port} (token "${token}")`);
console.log(`Rooms: ${areas.map((a) => a.name).join(", ")}. Radars: ${SAMPLE_RADARS.map((r) => radarPrefix(r)).join(", ")}`);

const start = Date.now();
const noise = () => Math.random() * 2 - 1;
let reportedArea = "kitchen";
let seenArea = "kitchen";
let seenSince = start;
const lastReading = new Map<string, string>();
let juanLost = false;

/** Seen by radars: walking, or not still for long. */
const visible = (w: Whereabouts) => w.stillFor < RADAR_LOSES_STILL_AFTER_S;

function tick(): void {
  const now = Date.now();
  const seconds = (now - start) / 1000;
  const juanNow = juanWhereabouts(seconds);
  const dogNow = dogWhereabouts(seconds);
  const juan = juanNow.at;

  // Bermuda: the room he's been in for a few seconds (a doorway gap keeps the last one).
  const area = roomAt(juan, juanNow.floor)?.areaId;
  if (area && area !== seenArea) {
    seenArea = area;
    seenSince = now;
  }
  if (seenArea !== reportedArea && now - seenSince >= BERMUDA_LAG_MS) {
    reportedArea = seenArea;
    ha.setState("sensor.juan_phone_area", areaName.get(reportedArea) ?? "unknown");
    console.log(`Juan's phone → ${areaName.get(reportedArea)}`);
  }

  if (juanLost !== !visible(juanNow)) {
    juanLost = !juanLost;
    console.log(juanLost ? "Juan is sitting still: the radar loses him" : "Juan moves: the radar sees him again");
  }

  // Radars: targets 1–3 are whoever the radar can see, nearest first; NA (or 0, 0) is "nobody".
  const bodies = [juanNow, dogNow].filter(visible);
  for (const radar of SAMPLE_RADARS) {
    const readings = bodies
      .map((body) => radarReading(radar, body, noise))
      .filter((r): r is Point => r !== null && Math.random() >= DROPOUT)
      .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))
      .slice(0, 3);
    const prefix = radarPrefix(radar);
    const legacy = SAMPLE_SENSOR_OPTIONS.legacy.includes(radar.device);
    for (const n of [1, 2, 3] as const) {
      const reading = readings[n - 1] ?? null;
      const key = reading ? `${reading.x},${reading.y}` : "NA";
      if (lastReading.get(`${radar.device}/${n}`) === key) continue;
      lastReading.set(`${radar.device}/${n}`, key);
      for (const [entityId, value] of targetUpdates(prefix, n, reading, legacy)) ha.setState(entityId, value);
    }
  }

  if (truthFile) {
    const describe = (w: Whereabouts) => ({
      ...toMm(w.at),
      floor: w.floor,
      room: roomAt(w.at, w.floor)?.areaId ?? null,
      stillForS: Math.round(w.stillFor),
      seen: visible(w) && !w.onStairs,
    });
    writeFileSync(truthFile, JSON.stringify({ ts: now, juan: { ...describe(juanNow), phoneArea: reportedArea }, dog: describe(dogNow) }));
  }
}

tick();
setInterval(tick, 250);

process.on("SIGINT", () => void ha.close().then(() => process.exit(0)));
process.on("SIGTERM", () => void ha.close().then(() => process.exit(0)));
