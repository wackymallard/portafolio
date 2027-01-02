import { discoverEntities, radarHealth, type HaState } from "@homeradar/core";
import { describe, expect, it } from "vitest";
import { SAMPLE_RADARS, radarPrefix } from "./sampleHome";
import { SAMPLE_SENSOR_OPTIONS, sampleSensorSetup, targetUpdates } from "./sampleSensors";

const setup = sampleSensorSetup(SAMPLE_RADARS, SAMPLE_SENSOR_OPTIONS);
const value = (id: string) => setup.states[id]?.state;

describe("sampleSensorSetup", () => {
  it("gives a room box xy targets and healthy diagnostics", () => {
    expect(value("sensor.kitchen_radar_target_1_xy")).toBe("NA");
    expect(value("binary_sensor.kitchen_radar_radar_link")).toBe("on");
    expect(value("sensor.kitchen_radar_radar_firmware")).toBe("V2.02.23090617");
    expect(value("sensor.kitchen_radar_wifi_signal")).toBe("-58");
    expect(value("sensor.kitchen_radar_bluetooth_heard")).toBe("37");
    expect(value("switch.kitchen_radar_radar_bluetooth")).toBe("off");
  });

  it("gives the office old x and y sensors and no diagnostics, like someone's own YAML", () => {
    expect(value("sensor.office_radar_target_1_x")).toBe("0");
    expect(value("sensor.office_radar_target_1_y")).toBe("0");
    expect(value("sensor.office_radar_target_1_xy")).toBeUndefined();
    expect(value("sensor.office_radar_wifi_signal")).toBeUndefined();
  });

  it("leaves the loft box without an area", () => {
    expect(setup.devices.find((d) => d.id === "loft-radar")?.area_id).toBeNull();
  });

  it("gives the bedroom old radar firmware with its Bluetooth on", () => {
    expect(value("sensor.bedroom_radar_radar_firmware")).toBe("V1.02.22062416");
    expect(value("switch.bedroom_radar_radar_bluetooth")).toBe("on");
  });

  it("is found as every sample radar, each working", () => {
    const states: HaState[] = Object.entries(setup.states).map(([entity_id, s]) => ({
      entity_id,
      state: s.state,
      attributes: s.attributes ?? {},
    }));
    const found = discoverEntities(states, { entities: setup.entities, devices: setup.devices });
    expect(found.radars.map((r) => r.id).sort()).toEqual(SAMPLE_RADARS.map(radarPrefix).sort());
    const byId = new Map(states.map((s) => [s.entity_id, s]));
    for (const radar of found.radars) {
      const health = radarHealth({ radar, getState: (id) => byId.get(id), readingsLastMinute: 0, lastSeenSomeoneAt: null });
      expect(health.state, radar.id).toBe("working");
    }
  });
});

describe("targetUpdates", () => {
  it("sets one xy sensor for a room box", () => {
    expect(targetUpdates("sensor.kitchen_radar", 2, { x: -782, y: 1713 }, false)).toEqual([["sensor.kitchen_radar_target_2_xy", "-782,1713"]]);
  });

  it("says NA when nobody is there", () => {
    expect(targetUpdates("sensor.kitchen_radar", 2, null, false)).toEqual([["sensor.kitchen_radar_target_2_xy", "NA"]]);
  });

  it("sets x and y, 0 for nobody, on an old-style radar", () => {
    expect(targetUpdates("sensor.office_radar", 1, null, true)).toEqual([
      ["sensor.office_radar_target_1_x", "0"],
      ["sensor.office_radar_target_1_y", "0"],
    ]);
  });
});
