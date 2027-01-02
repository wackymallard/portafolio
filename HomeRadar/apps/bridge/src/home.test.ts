import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HomeAssistantClient } from "./ha/client";
import { HomeModel } from "./home";
import { BridgeStore } from "./store";
import { startFakeHomeAssistant, type FakeHomeAssistant, type FakeState } from "./testing/fakeHomeAssistant";

const waitFor = async (check: () => boolean, ms = 4_000) => {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
};

/** A HomeRadar room box in the kitchen, nobody in view. */
function kitchenBox(extra: Record<string, FakeState> = {}): Record<string, FakeState> {
  return {
    "sensor.kitchen_radar_target_1_xy": { state: "NA" },
    "sensor.kitchen_radar_target_2_xy": { state: "NA" },
    "sensor.kitchen_radar_target_3_xy": { state: "NA" },
    "binary_sensor.kitchen_radar_radar_link": { state: "on" },
    "sensor.kitchen_radar_radar_firmware": { state: "V2.02.23090617" },
    "sensor.kitchen_radar_wifi_signal": { state: "-58" },
    "sensor.kitchen_radar_bluetooth_heard": { state: "37" },
    "switch.kitchen_radar_radar_bluetooth": { state: "off" },
    ...extra,
  };
}

describe("HomeModel.radarHealth", () => {
  let dir: string;
  let ha: FakeHomeAssistant;
  let client: HomeAssistantClient;
  let model: HomeModel;

  async function start(states: Record<string, FakeState>): Promise<void> {
    dir = await mkdtemp(join(tmpdir(), "homeradar-home-"));
    ha = await startFakeHomeAssistant({
      token: "token",
      states,
      areas: [{ area_id: "kitchen", name: "Kitchen" }],
      entities: [{ entity_id: "sensor.kitchen_radar_target_1_xy", platform: "esphome", device_id: "kitchen-radar" }],
      devices: [{ id: "kitchen-radar", name: "kitchen-radar", area_id: "kitchen" }],
    });
    client = new HomeAssistantClient({ url: ha.url, token: "token" });
    client.start();
    model = new HomeModel(await BridgeStore.open(dir), client, { throttleMs: 10 });
    await waitFor(() => client.status === "connected" && model.discovery.radars.length === 1);
    // Let the entity subscription settle before counting.
    await new Promise((r) => setTimeout(r, 100));
  }

  /** Sets a state and waits until the bridge has it. */
  async function set(entityId: string, value: string): Promise<void> {
    ha.setState(entityId, value);
    await waitFor(() => client.states.get(entityId)?.state === value);
  }

  beforeEach(() => {
    dir = "";
  });

  afterEach(async () => {
    model?.stop();
    client?.stop();
    await ha?.close();
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("counts target readings over the last minute", async () => {
    await start(kitchenBox());
    for (let i = 1; i <= 5; i++) await set("sensor.kitchen_radar_target_1_xy", `${i * 100},1500`);
    const [health] = model.radarHealth();
    expect(health).toMatchObject({ id: "sensor.kitchen_radar", state: "working", readingsPerSecond: 0.1 });
    expect(model.radarHealth(Date.now() + 61_000)[0]!.readingsPerSecond).toBe(0);
  });

  it("counts a frame once when a radar has both xy and x/y sensors", async () => {
    await start(
      kitchenBox({
        "sensor.kitchen_radar_target_1_x": { state: "0" },
        "sensor.kitchen_radar_target_1_y": { state: "0" },
      }),
    );
    await set("sensor.kitchen_radar_target_1_xy", "300,1200");
    await set("sensor.kitchen_radar_target_1_x", "300");
    await set("sensor.kitchen_radar_target_1_y", "1200");
    // 1 reading in 60 s rounds to 0.0 per second, so look at the raw count through a longer window.
    expect(model.readingsLastMinute("sensor.kitchen_radar")).toBe(1);
  });

  it("counts x changes only for a radar with old x/y sensors", async () => {
    await start({
      "sensor.kitchen_radar_target_1_x": { state: "0" },
      "sensor.kitchen_radar_target_1_y": { state: "0" },
    });
    await set("sensor.kitchen_radar_target_1_x", "300");
    await set("sensor.kitchen_radar_target_1_y", "1200");
    expect(model.readingsLastMinute("sensor.kitchen_radar")).toBe(1);
  });

  it("remembers when the radar last saw someone", async () => {
    await start(kitchenBox());
    expect(model.radarHealth()[0]!.lastSeenSomeoneAt).toBeNull();
    await set("sensor.kitchen_radar_target_1_xy", "300,1200");
    await waitFor(() => model.live().radars[0]?.targets.length === 1);
    const seen = model.radarHealth()[0]!.lastSeenSomeoneAt;
    expect(seen).not.toBeNull();
    await set("sensor.kitchen_radar_target_1_xy", "NA");
    await waitFor(() => model.live().radars[0]?.targets.length === 0);
    expect(model.radarHealth()[0]!.lastSeenSomeoneAt).toBe(seen);
  });

  it("says the radar isn't answering when its link is off", async () => {
    await start(kitchenBox());
    await set("binary_sensor.kitchen_radar_radar_link", "off");
    expect(model.radarHealth()[0]!.state).toBe("radar_not_answering");
  });
});
