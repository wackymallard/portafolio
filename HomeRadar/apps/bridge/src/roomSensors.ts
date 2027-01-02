import type { BridgeRadar, RadarHealth, RadarWarning } from "@homeradar/core";

/**
 * The setup page's Room sensors card: one row per room box (ESP32 + LD2450)
 * with how it's doing and what to fix, in words that point at the README
 * guide's step numbers.
 */

export function escapeHtml(text: unknown): string {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export interface RoomSensorsInput {
  radars: BridgeRadar[];
  health: RadarHealth[];
  areaNames: Map<string, string>;
  /** radar prefix → floor name, for radars placed on the shared plan */
  placed: Map<string, string>;
  now: number;
  /** formats an epoch ms as a time, e.g. "14:02" */
  time: (ms: number) => string;
  /** Standalone mode: a button that turns the radar's own Bluetooth off, in place of pointing at Home Assistant. */
  bluetoothOffForm?: (radarId: string) => string;
}

/** Someone seen this recently counts as "now". */
const SEEING_NOW_MS = 5_000;

function warningText(w: RadarWarning): string {
  switch (w.kind) {
    case "no_area":
      return "No area in Home Assistant: give this box its room's area (Settings → Devices & services → ESPHome → the box), so Bermuda and the map know where it is.";
    case "old_firmware":
      return `Radar firmware ${w.version} is too old: update it with the HLKRadarTool app (guide step 7).`;
    case "radar_bluetooth_on":
      return "The radar's own Bluetooth is on: turn off Radar Bluetooth on the box's page in Home Assistant (guide step 7).";
    case "no_bluetooth_heard":
      return "Heard no Bluetooth in the last minute: check it runs the HomeRadar room program (guide step 5).";
    case "weak_wifi":
      return `Weak Wi-Fi (${w.dbm} dBm): move the box or your router closer.`;
  }
}

function statusLine(h: RadarHealth | undefined, input: RoomSensorsInput): string {
  if (!h) return "";
  if (h.state === "offline") {
    const text = h.offlineSince !== null ? `Offline since ${input.time(h.offlineSince)}: check its power and Wi-Fi` : "Offline: check its power and Wi-Fi";
    return `<span class="warn">${escapeHtml(text)}</span>`;
  }
  if (h.state === "radar_not_answering") {
    return `<span class="warn">${escapeHtml("Radar not answering: check the 4 wires (TX and RX crossed)")}</span>`;
  }
  const parts = [`${h.readingsPerSecond.toFixed(1)} readings/s`];
  if (h.wifi) parts.push(`Wi-Fi ${h.wifi.quality}`);
  if (h.bluetoothHeard !== null && h.bluetoothHeard > 0) parts.push("hearing Bluetooth");
  if (h.lastSeenSomeoneAt !== null) {
    const ago = input.now - h.lastSeenSomeoneAt;
    parts.push(ago <= SEEING_NOW_MS ? "seeing someone now" : `last saw someone ${Math.max(1, Math.round(ago / 60_000))} min ago`);
  }
  return `<span class="ok">${escapeHtml(parts.join(" · "))}</span>`;
}

function row(radar: BridgeRadar, h: RadarHealth | undefined, input: RoomSensorsInput): string {
  const area = radar.areaId
    ? escapeHtml(input.areaNames.get(radar.areaId) ?? radar.areaId)
    : `<span class="warn">⚠ no area</span>`;
  const floor = input.placed.get(radar.id);
  const where = floor ? `placed on ${escapeHtml(floor)}` : `<span class="warn">not on the plan yet</span>`;
  const warnings = (h?.warnings ?? []).map((w) =>
      w.kind === "radar_bluetooth_on" && input.bluetoothOffForm
        ? `<p class="warn small">The radar's own Bluetooth is on, and isn't needed. ${input.bluetoothOffForm(radar.id)}</p>`
        : `<p class="warn small">${escapeHtml(warningText(w))}</p>`,
    ).join("");
  return `<div class="row"><div><strong>${escapeHtml(radar.name)}</strong> · ${area} · ${where}<br><span class="small">${statusLine(h, input)}</span> <code class="small">${escapeHtml(radar.id)}</code>${warnings}</div></div>`;
}

export function renderRoomSensors(input: RoomSensorsInput): string {
  const byId = new Map(input.health.map((h) => [h.id, h]));
  const rows = input.radars.length
    ? input.radars.map((radar) => row(radar, byId.get(radar.id), input)).join("")
    : input.bluetoothOffForm
      ? `<p class="muted">No room sensors yet. Add a room box above.</p>`
      : `<p class="muted">No room sensors found yet. Build one with the guide (steps 4–7): it shows up here once Home Assistant has it. HomeRadar looks for sensors named like <code>sensor.kitchen_radar_target_1_xy</code> (or <code>_target_1_x</code> and <code>_y</code>).</p>`;
  return `<section class="card" id="room-sensors"><h2>Room sensors</h2>${rows}<p class="muted small">Place each radar on your plan in the app: Plan → choose a floor → Radars.</p></section>`;
}
