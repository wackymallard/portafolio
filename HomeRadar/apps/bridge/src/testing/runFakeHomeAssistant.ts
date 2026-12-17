import { startFakeHomeAssistant } from "./fakeHomeAssistant";

/**
 * A pretend Home Assistant for trying the bridge without your real one:
 *
 *   pnpm --filter @homeradar/bridge fake-ha
 *
 * then start the bridge with HA_URL=http://127.0.0.1:8124 and HA_TOKEN=fake-token.
 * "Juan" moves between four areas every 12 seconds and the kitchen radar sees
 * one moving target.
 */

const token = process.env.FAKE_HA_TOKEN ?? "fake-token";
const port = Number(process.env.FAKE_HA_PORT ?? 8124);
const areas = [
  { area_id: "kitchen", name: "Kitchen" },
  { area_id: "living_room", name: "Living Room" },
  { area_id: "bedroom", name: "Bedroom" },
  { area_id: "office", name: "Office" },
];

const ha = await startFakeHomeAssistant({
  token,
  port,
  states: {
    "sensor.juan_phone_area": { state: "Kitchen", attributes: { friendly_name: "Juan Phone Area" } },
    "sensor.kitchen_radar_target_1_x": { state: "0", attributes: { friendly_name: "kitchen-radar Target 1 X", unit_of_measurement: "mm" } },
    "sensor.kitchen_radar_target_1_y": { state: "0", attributes: { unit_of_measurement: "mm" } },
    "sensor.kitchen_radar_target_2_x": { state: "0" },
    "sensor.kitchen_radar_target_2_y": { state: "0" },
    "sensor.kitchen_radar_target_3_x": { state: "0" },
    "sensor.kitchen_radar_target_3_y": { state: "0" },
  },
  areas,
  entities: [
    { entity_id: "sensor.juan_phone_area", platform: "bermuda" },
    { entity_id: "sensor.kitchen_radar_target_1_x", platform: "esphome", device_id: "radar1" },
  ],
  devices: [{ id: "radar1", name: "kitchen-radar", area_id: "kitchen" }],
});

console.log(`Fake Home Assistant on http://127.0.0.1:${ha.port} (token "${token}")`);

let step = 0;
setInterval(() => {
  step = (step + 1) % areas.length;
  ha.setState("sensor.juan_phone_area", areas[step]!.name);
  console.log(`Juan → ${areas[step]!.name}`);
}, 12_000);

let t = 0;
setInterval(() => {
  t += 1;
  const inKitchen = step === 0;
  ha.setState("sensor.kitchen_radar_target_1_x", inKitchen ? String(Math.round(600 * Math.sin(t / 5))) : "0");
  ha.setState("sensor.kitchen_radar_target_1_y", inKitchen ? String(Math.round(1800 + 500 * Math.cos(t / 7))) : "0");
}, 500);

process.on("SIGINT", () => void ha.close().then(() => process.exit(0)));
process.on("SIGTERM", () => void ha.close().then(() => process.exit(0)));
