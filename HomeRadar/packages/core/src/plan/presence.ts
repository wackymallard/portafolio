import type { Point } from "../geometry/index";

/**
 * Where a track's position comes from.
 * - "phone+radar": a radar target labelled with the person whose phone is in that room
 * - "radar": a radar target nobody's phone accounts for (unknown person)
 * - "phone": the phone is in a room but no radar sees a body there; drawn at the room centre
 */
export type TrackSource = "phone+radar" | "radar" | "phone";

export type MotionState = "walking" | "still";

export interface MotionInfo {
  state: MotionState;
  /** Epoch ms when the current state began. */
  since: number;
}

export interface Track {
  /** Stable id: "person:<personId>" for household members, "unknown:<n>" otherwise. */
  id: string;
  personId: string | null;
  floorId: string;
  roomId: string | null;
  /** Floor millimetres. */
  position: Point;
  source: TrackSource;
  motion: MotionInfo;
  /**
   * The radar lost this person (it misses people who sit still), so the dot
   * stays where it last saw them. Only while their phone stays in that room.
   */
  held?: boolean;
}

export interface Snapshot {
  /** Epoch ms. */
  ts: number;
  tracks: Track[];
}
