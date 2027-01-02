import type { BridgeRadar, RadarHealth } from "@homeradar/core";
import { describe, expect, it } from "vitest";
import { escapeHtml, renderRoomSensors, type RoomSensorsInput } from "./roomSensors";

const NOW = Date.parse("2026-12-17T14:10:00Z");
const kitchen: BridgeRadar = { id: "sensor.kitchen_radar", name: "Kitchen Radar", areaId: "kitchen" };

function health(overrides: Partial<RadarHealth> = {}): RadarHealth {
  return {
    id: "sensor.kitchen_radar",
    state: "working",
    offlineSince: null,
    readingsPerSecond: 4,
    lastSeenSomeoneAt: null,
    wifi: { dbm: -58, quality: "good" },
    bluetoothHeard: 37,
    firmware: "V2.02.23090617",
    warnings: [],
    ...overrides,
  };
}

function render(h: Partial<RadarHealth> = {}, input: Partial<RoomSensorsInput> = {}): string {
  return renderRoomSensors({
    radars: [kitchen],
    health: [health(h)],
    areaNames: new Map([["kitchen", "Kitchen"]]),
    placed: new Map([["sensor.kitchen_radar", "Ground floor"]]),
    now: NOW,
    time: (ms) => new Date(ms).toISOString().slice(11, 16),
    ...input,
  });
}

describe("renderRoomSensors", () => {
  it("is a card titled Room sensors with the placing hint", () => {
    const html = render();
    expect(html).toMatch(/^<section class="card"[^>]*><h2>Room sensors<\/h2>/);
    expect(html).toContain("Place each radar on your plan in the app: Plan → choose a floor → Radars.");
  });

  it("heads each row with the box, its area and where it's placed", () => {
    expect(render()).toContain("<strong>Kitchen Radar</strong> · Kitchen · placed on Ground floor");
    expect(render()).not.toContain("⚠ no area");
    expect(render({}, { placed: new Map() })).toContain('<span class="warn">not on the plan yet</span>');
  });

  it("says no area when the box has none", () => {
    expect(render({}, { radars: [{ ...kitchen, areaId: null }] })).toContain("⚠ no area");
  });

  it("shows readings, Wi-Fi and Bluetooth for a working box", () => {
    expect(render()).toContain("4.0 readings/s · Wi-Fi good · hearing Bluetooth");
  });

  it("leaves out what a box doesn't report", () => {
    const html = render({ wifi: null, bluetoothHeard: null });
    expect(html).toContain("4.0 readings/s");
    expect(html).not.toContain("Wi-Fi");
    expect(html).not.toContain("hearing Bluetooth");
  });

  it("doesn't claim to hear Bluetooth when it heard nothing", () => {
    expect(render({ bluetoothHeard: 0 })).not.toContain("hearing Bluetooth");
  });

  it("says when someone is in view now", () => {
    expect(render({ lastSeenSomeoneAt: NOW - 2_000 })).toContain(" · seeing someone now");
  });

  it("says how long ago it last saw someone", () => {
    expect(render({ lastSeenSomeoneAt: NOW - 12 * 60_000 })).toContain(" · last saw someone 12 min ago");
  });

  it("says when an offline box went offline", () => {
    const html = render({ state: "offline", offlineSince: Date.parse("2026-12-17T14:02:00Z") });
    expect(html).toContain("Offline since 14:02: check its power and Wi-Fi");
    expect(html).not.toContain("readings/s");
  });

  it("says offline without a time when it doesn't know when", () => {
    expect(render({ state: "offline" })).toContain("Offline: check its power and Wi-Fi");
  });

  it("points at the wires when the radar isn't answering", () => {
    expect(render({ state: "radar_not_answering" })).toContain("Radar not answering: check the 4 wires (TX and RX crossed)");
  });

  it("explains each warning", () => {
    const cases: Array<[RadarHealth["warnings"][number], string]> = [
      [
        { kind: "no_area" },
        "No area in Home Assistant: give this box its room's area (Settings → Devices & services → ESPHome → the box), so Bermuda and the map know where it is.",
      ],
      [{ kind: "old_firmware", version: "V1.02.22062416" }, "Radar firmware V1.02.22062416 is too old: update it with the HLKRadarTool app (guide step 7)."],
      [
        { kind: "radar_bluetooth_on" },
        "The radar's own Bluetooth is on: turn off Radar Bluetooth on the box's page in Home Assistant (guide step 7).",
      ],
      [{ kind: "no_bluetooth_heard" }, "Heard no Bluetooth in the last minute: check it runs the HomeRadar room program (guide step 5)."],
      [{ kind: "weak_wifi", dbm: -84 }, "Weak Wi-Fi (-84 dBm): move the box or your router closer."],
    ];
    for (const [warning, text] of cases) {
      expect(render({ warnings: [warning] })).toContain(`<p class="warn small">${escapeHtml(text)}</p>`);
    }
  });

  it("escapes names from Home Assistant", () => {
    expect(render({}, { radars: [{ ...kitchen, name: "<b>Kitchen</b>" }] })).toContain(escapeHtml("<b>Kitchen</b>"));
  });

  it("explains how to get a first room sensor", () => {
    expect(render({}, { radars: [], health: [] })).toContain(
      "No room sensors found yet. Build one with the guide (steps 4–7): it shows up here once Home Assistant has it. HomeRadar looks for sensors named like <code>sensor.kitchen_radar_target_1_xy</code> (or <code>_target_1_x</code> and <code>_y</code>).",
    );
  });
});
