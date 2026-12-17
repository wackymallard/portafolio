import type { BridgeRadar, HaArea, RadarFrame, RadarTarget } from "./types";

/**
 * Finding the right entities among everything in Home Assistant. The shapes
 * below are the parts of Home Assistant's WebSocket API responses we use.
 */

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  /** ISO time (from get_states) or epoch ms (normalised by the bridge). */
  last_changed?: string | number;
  last_updated?: string | number;
}

export interface HaEntityEntry {
  entity_id: string;
  platform?: string;
  device_id?: string | null;
  area_id?: string | null;
  disabled_by?: string | null;
  name?: string | null;
  original_name?: string | null;
}

export interface HaDeviceEntry {
  id: string;
  name?: string | null;
  name_by_user?: string | null;
  area_id?: string | null;
}

export interface HaAreaEntry {
  area_id: string;
  name: string;
}

export interface HaRegistries {
  entities?: HaEntityEntry[];
  devices?: HaDeviceEntry[];
  areas?: HaAreaEntry[];
}

export interface DiscoveredPhone {
  entityId: string;
  name: string;
  state: string;
  /** True when Home Assistant's entity registry says Bermuda made it. */
  fromBermuda: boolean;
  suggestedPersonName: string;
}

export interface Discovery {
  phones: DiscoveredPhone[];
  radars: BridgeRadar[];
  areas: HaArea[];
}

const AREA_SENSOR = /^sensor\.[a-z0-9_]+_area$/;
const RADAR_SENSOR = /^(sensor\.[a-z0-9_]+?)_target_([1-3])_(x|y)$/;

function friendlyName(state: HaState | undefined): string | undefined {
  const name = state?.attributes["friendly_name"];
  return typeof name === "string" && name.trim() ? name.trim() : undefined;
}

/** "Juan Phone Area" → "Juan"; "sensor.sam_phone_area" → "Sam". Only a suggestion: you confirm it. */
export function suggestPersonName(entityId: string, friendly?: string): string {
  const deviceWords = /\b(phone|iphone|android|pixel|galaxy|mobile|cell|watch|area|bermuda|ble)\b/gi;
  const fromFriendly = (friendly ?? "")
    .replace(deviceWords, " ")
    .replace(/['’]s\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (fromFriendly) return fromFriendly;
  const token = entityId.replace(/^sensor\./, "").split("_")[0] ?? "";
  return token ? token[0]!.toUpperCase() + token.slice(1) : "";
}

function stripRadarSuffix(name: string): string {
  return name.replace(/\s*target\s*1\s*x\s*$/i, "").trim();
}

export function discoverEntities(states: HaState[], registries: HaRegistries = {}): Discovery {
  const byId = new Map(states.map((s) => [s.entity_id, s]));
  const entityEntries = new Map((registries.entities ?? []).map((e) => [e.entity_id, e]));
  const devices = new Map((registries.devices ?? []).map((d) => [d.id, d]));
  const enabled = (entityId: string) => !entityEntries.get(entityId)?.disabled_by;

  // Phones: Bermuda area sensors. If the registry knows which sensors Bermuda
  // made, use only those; otherwise fall back to the "_area" naming.
  const areaSensors = states.filter((s) => AREA_SENSOR.test(s.entity_id) && enabled(s.entity_id));
  const bermuda = areaSensors.filter((s) => entityEntries.get(s.entity_id)?.platform === "bermuda");
  const phoneStates = bermuda.length > 0 ? bermuda : areaSensors;
  const phones: DiscoveredPhone[] = phoneStates
    .map((s) => {
      const name = friendlyName(s) ?? s.entity_id;
      return {
        entityId: s.entity_id,
        name,
        state: s.state,
        fromBermuda: entityEntries.get(s.entity_id)?.platform === "bermuda",
        suggestedPersonName: suggestPersonName(s.entity_id, friendlyName(s)),
      };
    })
    .sort((a, b) => a.entityId.localeCompare(b.entityId));

  // Radars: group "<prefix>_target_<n>_x/_y" sensors by prefix.
  const prefixes = new Set<string>();
  for (const s of states) {
    const match = RADAR_SENSOR.exec(s.entity_id);
    if (match && enabled(s.entity_id)) prefixes.add(match[1]!);
  }
  const radars: BridgeRadar[] = [...prefixes]
    .filter((p) => byId.has(`${p}_target_1_x`) && byId.has(`${p}_target_1_y`))
    .sort()
    .map((prefix) => {
      const entry = entityEntries.get(`${prefix}_target_1_x`);
      const device = entry?.device_id ? devices.get(entry.device_id) : undefined;
      const deviceName = device?.name_by_user || device?.name || undefined;
      const fromState = friendlyName(byId.get(`${prefix}_target_1_x`));
      const name = deviceName || (fromState ? stripRadarSuffix(fromState) : "") || prefix.replace(/^sensor\./, "");
      return { id: prefix, name, areaId: entry?.area_id ?? device?.area_id ?? null };
    });

  const areas: HaArea[] = (registries.areas ?? [])
    .map((a) => ({ id: a.area_id, name: a.name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { phones, radars, areas };
}

/** All entity ids the bridge needs to watch for these people and radars. */
export function watchedEntityIds(phoneEntities: string[], radarPrefixes: string[]): string[] {
  const ids = new Set(phoneEntities);
  for (const prefix of radarPrefixes) {
    for (let i = 1; i <= 3; i++) {
      ids.add(`${prefix}_target_${i}_x`);
      ids.add(`${prefix}_target_${i}_y`);
    }
  }
  return [...ids].sort();
}

export function parseHaTime(value: string | number | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Reads the LD2450's three targets. 0, 0 means "no target"; unavailable sensors mean the radar is offline. */
export function readRadarFrame(prefix: string, getState: (entityId: string) => HaState | undefined): RadarFrame {
  const targets: RadarTarget[] = [];
  let available = false;
  let updatedAt: number | null = null;
  for (let index = 1; index <= 3; index++) {
    const xs = getState(`${prefix}_target_${index}_x`);
    const ys = getState(`${prefix}_target_${index}_y`);
    for (const s of [xs, ys]) {
      const t = parseHaTime(s?.last_updated ?? s?.last_changed);
      if (t !== null && (updatedAt === null || t > updatedAt)) updatedAt = t;
    }
    const x = Number(xs?.state);
    const y = Number(ys?.state);
    if (xs?.state === undefined || ys?.state === undefined || xs.state === "" || ys.state === "") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    available = true;
    if (x === 0 && y === 0) continue;
    targets.push({ index, x: Math.round(x), y: Math.round(y) });
  }
  return { id: prefix, targets, available, updatedAt };
}
