import type { Track } from "../plan/presence";

/**
 * What the bridge tells paired apps about the house, in its own words.
 * Entity ids are included so the app can show you what it is reading, but the
 * app never talks to Home Assistant itself.
 */

export interface BridgePerson {
  id: string;
  name: string;
  initial: string;
  color: string;
  /** Bermuda area sensor, e.g. "sensor.juan_phone_area". */
  phoneAreaEntity: string;
}

/** A Home Assistant area (Settings → Areas). */
export interface HaArea {
  id: string;
  name: string;
}

export interface BridgeRadar {
  /** Entity prefix, e.g. "sensor.kitchen_radar" (targets are <prefix>_target_1_xy, or _target_1_x and _y, and so on). */
  id: string;
  name: string;
  /** The Home Assistant area of the radar's device, if it has one. */
  areaId: string | null;
}

export interface BridgeHome {
  people: BridgePerson[];
  areas: HaArea[];
  radars: BridgeRadar[];
}

/**
 * The bridge's link to Home Assistant.
 * - not_configured: no token (running outside Home Assistant without HA_TOKEN)
 * - auth_failed: Home Assistant rejected the token
 */
export type HaStatus = "connecting" | "connected" | "not_configured" | "auth_failed" | "error";

export interface PersonPresence {
  personId: string;
  /** The Bermuda sensor's raw state, or null if the entity doesn't exist. */
  state: string | null;
  /** The matched Home Assistant area, if the state named one. */
  areaId: string | null;
  /** Area name to match rooms by: the area's name, or the raw state if no area matched. */
  areaName: string | null;
  /** Epoch ms when the state last changed (from Home Assistant). */
  since: number | null;
}

export interface RadarTarget {
  /** 1, 2 or 3 on the LD2450. */
  index: number;
  /** Millimetres, relative to the sensor, as ESPHome reports them. */
  x: number;
  y: number;
}

export interface RadarFrame {
  id: string;
  /** Only targets that are present (the LD2450 reports 0, 0 for "no target"). */
  targets: RadarTarget[];
  /** False when the sensors are unavailable (radar offline). */
  available: boolean;
  /** Epoch ms of the newest reading. */
  updatedAt: number | null;
}

export interface BridgeLive {
  ts: number;
  ha: HaStatus;
  haMessage?: string;
  people: PersonPresence[];
  radars: RadarFrame[];
  /**
   * Phones and radars fused into dots on the shared plan (milestone 4): one
   * per person, plus unknown people. Missing when there's no shared plan yet,
   * or from a bridge older than milestone 4; the app then places people by
   * their phone's room.
   */
  tracks?: Track[];
}
