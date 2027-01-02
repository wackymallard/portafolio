import { describe, expect, it } from "vitest";
import { compareRadarFirmware, radarHealth, type RadarHealthInput } from "../home/health";
import type { HaState } from "../home/discovery";
import type { BridgeRadar } from "../home/types";

const state = (entity_id: string, value: string, changed = "2026-12-17T10:00:00+00:00"): HaState => ({
  entity_id,
  state: value,
  attributes: {},
  last_changed: changed,
  last_updated: changed,
});

const kitchen: BridgeRadar = { id: "sensor.kitchen_radar", name: "Kitchen Radar", areaId: "kitchen" };

/** A HomeRadar room box with every sensor, overridable per entity. */
function box(overrides: Record<string, string | null> = {}): Map<string, HaState> {
  const values: Record<string, string | null> = {
    "sensor.kitchen_radar_target_1_xy": "NA",
    "sensor.kitchen_radar_target_2_xy": "NA",
    "sensor.kitchen_radar_target_3_xy": "NA",
    "binary_sensor.kitchen_radar_radar_link": "on",
    "sensor.kitchen_radar_radar_firmware": "V2.02.23090617",
    "sensor.kitchen_radar_wifi_signal": "-58",
    "sensor.kitchen_radar_bluetooth_heard": "37",
    "switch.kitchen_radar_radar_bluetooth": "off",
    ...overrides,
  };
  const states = new Map<string, HaState>();
  for (const [id, value] of Object.entries(values)) if (value !== null) states.set(id, state(id, value));
  return states;
}

function input(states: Map<string, HaState>, extra: Partial<RadarHealthInput> = {}): RadarHealthInput {
  return { radar: kitchen, getState: (id) => states.get(id), readingsLastMinute: 240, lastSeenSomeoneAt: null, ...extra };
}

describe("radarHealth", () => {
  it("says a box with every diagnostic fine is working", () => {
    expect(radarHealth(input(box()))).toMatchObject({
      id: "sensor.kitchen_radar",
      state: "working",
      offlineSince: null,
      readingsPerSecond: 4,
      wifi: { dbm: -58, quality: "good" },
      bluetoothHeard: 37,
      firmware: "V2.02.23090617",
      warnings: [],
    });
  });

  it("rounds readings per second to one decimal", () => {
    expect(radarHealth(input(box(), { readingsLastMinute: 5 })).readingsPerSecond).toBe(0.1);
  });

  it("says a box whose targets are unavailable is offline, since when they went", () => {
    const changed = "2026-12-17T14:02:00+00:00";
    const states = box();
    for (const n of [1, 2, 3]) states.set(`sensor.kitchen_radar_target_${n}_xy`, state(`sensor.kitchen_radar_target_${n}_xy`, "unavailable", changed));
    const health = radarHealth(input(states, { radar: { ...kitchen, areaId: null } }));
    expect(health.state).toBe("offline");
    expect(health.offlineSince).toBe(Date.parse("2026-12-17T14:02:00Z"));
    expect(health.warnings).toContainEqual({ kind: "no_area" });
  });

  it("says the radar isn't answering when the radar link is off", () => {
    expect(radarHealth(input(box({ "binary_sensor.kitchen_radar_radar_link": "off" }))).state).toBe("radar_not_answering");
  });

  it("warns when the box has no area", () => {
    expect(radarHealth(input(box(), { radar: { ...kitchen, areaId: null } })).warnings).toEqual([{ kind: "no_area" }]);
  });

  it("warns about radar firmware that's too old", () => {
    expect(radarHealth(input(box({ "sensor.kitchen_radar_radar_firmware": "V1.02.22062416" }))).warnings).toEqual([
      { kind: "old_firmware", version: "V1.02.22062416" },
    ]);
  });

  it("warns when the radar's own Bluetooth is on", () => {
    expect(radarHealth(input(box({ "switch.kitchen_radar_radar_bluetooth": "on" }))).warnings).toEqual([{ kind: "radar_bluetooth_on" }]);
  });

  it("warns when no Bluetooth was heard in the last minute", () => {
    expect(radarHealth(input(box({ "sensor.kitchen_radar_bluetooth_heard": "0" }))).warnings).toEqual([{ kind: "no_bluetooth_heard" }]);
  });

  it("warns about weak Wi-Fi", () => {
    const health = radarHealth(input(box({ "sensor.kitchen_radar_wifi_signal": "-84" })));
    expect(health.wifi).toEqual({ dbm: -84, quality: "weak" });
    expect(health.warnings).toEqual([{ kind: "weak_wifi", dbm: -84 }]);
  });

  it("calls -72 dBm fair, without a warning", () => {
    const health = radarHealth(input(box({ "sensor.kitchen_radar_wifi_signal": "-72" })));
    expect(health.wifi).toEqual({ dbm: -72, quality: "fair" });
    expect(health.warnings).toEqual([]);
  });

  it("ignores radar firmware text it can't read", () => {
    for (const firmware of ["", "unknown"]) {
      const health = radarHealth(input(box({ "sensor.kitchen_radar_radar_firmware": firmware })));
      expect(health.firmware).toBeNull();
      expect(health.warnings).toEqual([]);
    }
  });

  it("shows a box without diagnostics (its own YAML) as working, with nothing to warn about", () => {
    const onlyTargets = box({
      "binary_sensor.kitchen_radar_radar_link": null,
      "sensor.kitchen_radar_radar_firmware": null,
      "sensor.kitchen_radar_wifi_signal": null,
      "sensor.kitchen_radar_bluetooth_heard": null,
      "switch.kitchen_radar_radar_bluetooth": null,
    });
    expect(radarHealth(input(onlyTargets))).toMatchObject({ state: "working", wifi: null, bluetoothHeard: null, firmware: null, warnings: [] });
  });

  it("hides a diagnostic that's unavailable while the radar works", () => {
    const health = radarHealth(input(box({ "sensor.kitchen_radar_wifi_signal": "unavailable" })));
    expect(health).toMatchObject({ state: "working", wifi: null, warnings: [] });
  });

  it("reads a box with old x and y sensors", () => {
    const states = new Map(
      ["x", "y"].map((axis) => [`sensor.kitchen_radar_target_1_${axis}`, state(`sensor.kitchen_radar_target_1_${axis}`, "0")]),
    );
    expect(radarHealth(input(states)).state).toBe("working");
    const offline = new Map(
      ["x", "y"].map((axis) => [`sensor.kitchen_radar_target_1_${axis}`, state(`sensor.kitchen_radar_target_1_${axis}`, "unavailable")]),
    );
    expect(radarHealth(input(offline)).state).toBe("offline");
  });

  it("passes through when it last saw someone", () => {
    expect(radarHealth(input(box(), { lastSeenSomeoneAt: 1234 })).lastSeenSomeoneAt).toBe(1234);
  });
});

describe("compareRadarFirmware", () => {
  it("compares versions part by part, with or without the V", () => {
    expect(compareRadarFirmware("2.04.23101915", "V2.02.23090617")).toBeGreaterThan(0);
    expect(compareRadarFirmware("V1.02.22062416", "V2.02.23090617")).toBeLessThan(0);
    expect(compareRadarFirmware("V2.02.23090617", "2.02.23090617")).toBe(0);
  });

  it("gives null when a version doesn't parse", () => {
    expect(compareRadarFirmware("unknown", "V2.02.23090617")).toBeNull();
    expect(compareRadarFirmware("", "V2.02.23090617")).toBeNull();
  });
});
