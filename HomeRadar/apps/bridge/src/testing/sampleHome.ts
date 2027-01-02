import {
  MM_PER_FOOT,
  floorToRadar,
  inRadarView,
  pointInPolygon,
  type Point,
  type RadarSensor,
} from "@homeradar/core";

/**
 * The sample house: a 32 × 24 ft main floor and a small 22 × 12 ft upper
 * floor, joined by stairs in the corner of the living room. The main floor is
 * the picture in docs/sample-plan.png and what the pretend Home Assistant
 * simulates, so a plan traced from the picture lines up with the pretend
 * radars. The upper floor is two rectangles, quickest drawn on a grid.
 *
 * Coordinates are feet from each floor's top-left outside corner, y pointing
 * down, like the plan editor (which works in millimetres; see toMm).
 */

export const HOUSE_FT = { width: 32, height: 24 };
export const UPPER_FT = { width: 22, height: 12 };

export type SampleFloor = "main" | "upper";

export interface SampleRoom {
  name: string;
  floor: SampleFloor;
  /** Home Assistant area id; rooms without one (the bath) aren't tracked. */
  areaId: string | null;
  polygon: Point[];
}

export const SAMPLE_ROOMS: SampleRoom[] = [
  { name: "Kitchen", floor: "main", areaId: "kitchen", polygon: [p(0, 0), p(11, 0), p(11, 12), p(0, 12)] },
  { name: "Living Room", floor: "main", areaId: "living_room", polygon: [p(11, 0), p(32, 0), p(32, 12), p(11, 12)] },
  { name: "Bedroom", floor: "main", areaId: "bedroom", polygon: [p(0, 12), p(15, 12), p(15, 24), p(0, 24)] },
  // L-shaped: the bath takes the bottom-right corner.
  { name: "Office", floor: "main", areaId: "office", polygon: [p(15, 12), p(32, 12), p(32, 17), p(26, 17), p(26, 24), p(15, 24)] },
  { name: "Bath", floor: "main", areaId: null, polygon: [p(26, 17), p(32, 17), p(32, 24), p(26, 24)] },
  // Upstairs: the stairs come up in the loft's bottom-left corner. The guest room has no radar.
  { name: "Loft", floor: "upper", areaId: "loft", polygon: [p(0, 0), p(12, 0), p(12, 12), p(0, 12)] },
  { name: "Guest Room", floor: "upper", areaId: "guest_room", polygon: [p(12, 0), p(22, 0), p(22, 12), p(12, 12)] },
];

export interface SampleRadar {
  /** ESPHome device name; entities are sensor.<name with _>_target_N_xy (or _x and _y). */
  device: string;
  floor: SampleFloor;
  areaId: string;
  /** On the wall, feet. */
  at: Point;
  /** Facing into the room: 0 = right, 90 = down, 180 = left, 270 = up. */
  facingDeg: number;
}

export const SAMPLE_RADARS: SampleRadar[] = [
  { device: "kitchen-radar", floor: "main", areaId: "kitchen", at: p(5.5, 0), facingDeg: 90 },
  { device: "living-room-radar", floor: "main", areaId: "living_room", at: p(21.5, 0), facingDeg: 90 },
  { device: "bedroom-radar", floor: "main", areaId: "bedroom", at: p(7.5, 24), facingDeg: 270 },
  { device: "office-radar", floor: "main", areaId: "office", at: p(15, 18), facingDeg: 0 },
  { device: "loft-radar", floor: "upper", areaId: "loft", at: p(6, 0), facingDeg: 90 },
];

/** Where the stairs start downstairs (living room) and come out upstairs (loft), feet. */
export const SAMPLE_STAIRS = { main: p(12.5, 1.5), upper: p(1.5, 10.5) };
/** Seconds on the stairs, out of every radar's sight. */
export const STAIRS_S = 4;

/** Door openings (feet), for the picture and for Juan's walk. */
export const SAMPLE_DOORS = {
  kitchenLiving: { wall: "x" as const, at: 11, from: 8, to: 10.75 },
  livingBedroom: { wall: "y" as const, at: 12, from: 11.75, to: 14.5 },
  livingOffice: { wall: "y" as const, at: 12, from: 17, to: 19.75 },
  officeBath: { wall: "x" as const, at: 26, from: 18.5, to: 21 },
  front: { wall: "x" as const, at: 32, from: 3, to: 6 },
};

/** A stop on a walk: the points to walk through (on `floor`), then how long to stay (seconds). */
export interface Stop {
  floor?: SampleFloor;
  path: Point[];
  stay: number;
}

/**
 * Juan's day, as a loop: where he stops (feet) and how long he stays (seconds).
 * Between stops he walks through the doors at about 1 m/s. Once a loop he
 * goes upstairs: the loft, then the guest room (no radar there, so it's his
 * phone that says where he is).
 */
export const JUAN_LOOP: Stop[] = [
  { path: [p(4.5, 6)], stay: 14 }, // kitchen counter
  { path: [p(2.5, 3)], stay: 14 }, // the fridge: over 30 s in the kitchen, so it counts as a visit
  { path: [p(9.5, 9.4), p(12.5, 9.4), p(20, 6.5)], stay: 45 }, // sofa: long enough for the radar to lose him
  { path: [p(13.1, 10.5), p(13.1, 13.5), p(7.5, 17.5)], stay: 14 }, // bedroom
  { path: [p(4, 20)], stay: 12 }, // the wardrobe
  { path: [p(13.1, 13.5), p(13.1, 10.5), p(18.4, 10.5), p(18.4, 13.5), p(21, 15)], stay: 12 }, // office
  { path: [p(19.5, 20.5)], stay: 18 }, // office desk, round the corner of the L
  { path: [p(18.4, 13.5), p(18.4, 10.5), p(14, 5), SAMPLE_STAIRS.main], stay: 0 }, // to the stairs
  { floor: "upper", path: [SAMPLE_STAIRS.upper, p(6, 7)], stay: 15 }, // the loft
  { floor: "upper", path: [p(9, 3)], stay: 18 }, // the bookshelf
  { floor: "upper", path: [p(11, 5.2), p(13, 5.2), p(17, 6)], stay: 40 }, // the guest room
  { floor: "upper", path: [p(13, 5.2), p(11, 5.2), SAMPLE_STAIRS.upper], stay: 0 }, // back to the stairs
  { path: [SAMPLE_STAIRS.main, p(13, 6), p(12.5, 9.4), p(9.5, 9.4)], stay: 0 }, // down, and back to the kitchen
];

export const WALK_FT_PER_SECOND = 3.3;

/**
 * The dog (medium-large) potters about the living room: an unknown dot,
 * since it has no phone. It never leaves the room, so it never takes Juan's
 * name: it was always there before him.
 */
export const DOG_LOOP: Stop[] = [
  { path: [p(26, 4)], stay: 6 },
  { path: [p(29, 9)], stay: 5 },
  { path: [p(24, 10), p(15, 4)], stay: 7 },
  { path: [p(22, 8)], stay: 4 },
];

export const DOG_FT_PER_SECOND = 2.5;

/** After this long without walking, an LD2450 stops seeing someone (it tracks movement). */
export const RADAR_LOSES_STILL_AFTER_S = 8;

function p(x: number, y: number): Point {
  return { x, y };
}

export const toMm = (pt: Point): Point => ({ x: pt.x * MM_PER_FOOT, y: pt.y * MM_PER_FOOT });

export const radarPrefix = (radar: SampleRadar) => `sensor.${radar.device.replace(/-/g, "_")}`;

/** A radar as the plan editor would store it after placing it at its spot. */
export function sampleRadarSensor(radar: SampleRadar): RadarSensor {
  const at = toMm(radar.at);
  return {
    id: radar.device,
    roomId: radar.areaId,
    entityPrefix: radarPrefix(radar),
    pose: { x: at.x, y: at.y, rotationDeg: radar.facingDeg },
    flipX: false,
    rangeMm: 6000,
    fovDeg: 120,
  };
}

/** The room someone is in at a point (feet) on a floor, or null in a doorway gap. */
export function roomAt(pt: Point, floor: SampleFloor = "main"): SampleRoom | null {
  return SAMPLE_ROOMS.find((room) => room.floor === floor && pointInPolygon(pt, room.polygon)) ?? null;
}

export interface Whereabouts {
  floor: SampleFloor;
  /** Feet. */
  at: Point;
  /** Seconds since they stopped walking, or 0 while walking. */
  stillFor: number;
  /** On the stairs: no radar sees them. */
  onStairs: boolean;
}

interface Leg {
  floor: SampleFloor;
  from: Point;
  to: Point;
  duration: number;
  kind: "walk" | "stay" | "stairs";
}

/** Where someone following `loop` is `seconds` in. */
function follow(loop: Stop[], speed: number, seconds: number): Whereabouts {
  const legs: Leg[] = [];
  const last = loop[loop.length - 1]!;
  let here = last.path.at(-1)!;
  let floor: SampleFloor = last.floor ?? "main";
  for (const stop of loop) {
    const stopFloor = stop.floor ?? "main";
    let path = stop.path;
    if (stopFloor !== floor) {
      // Up or down the stairs: half the time at the bottom, half at the top.
      legs.push({ floor, from: here, to: here, duration: STAIRS_S / 2, kind: "stairs" });
      floor = stopFloor;
      here = path[0]!;
      legs.push({ floor, from: here, to: here, duration: STAIRS_S / 2, kind: "stairs" });
      path = path.slice(1);
    }
    for (const next of path) {
      legs.push({ floor, from: here, to: next, duration: Math.hypot(next.x - here.x, next.y - here.y) / speed, kind: "walk" });
      here = next;
    }
    if (stop.stay > 0) legs.push({ floor, from: here, to: here, duration: stop.stay, kind: "stay" });
  }
  const total = legs.reduce((sum, leg) => sum + leg.duration, 0);
  let t = ((seconds % total) + total) % total;
  for (const leg of legs) {
    if (t <= leg.duration) {
      const k = leg.duration === 0 ? 1 : t / leg.duration;
      const staying = leg.kind === "stay";
      // A little sway so a standing person isn't perfectly still.
      const sway = staying ? 0.25 : 0;
      return {
        floor: leg.floor,
        at: {
          x: leg.from.x + (leg.to.x - leg.from.x) * k + sway * Math.sin(seconds / 1.7),
          y: leg.from.y + (leg.to.y - leg.from.y) * k + sway * Math.cos(seconds / 2.3),
        },
        stillFor: staying ? t : 0,
        onStairs: leg.kind === "stairs",
      };
    }
    t -= leg.duration;
  }
  return { floor, at: here, stillFor: 0, onStairs: false };
}

/** Where Juan is `seconds` into his loop, in feet (on whichever floor he's on). */
export function juanAt(seconds: number): Point {
  return follow(JUAN_LOOP, WALK_FT_PER_SECOND, seconds).at;
}

/** Juan, and how long he has been standing or sitting still. */
export const juanWhereabouts = (seconds: number): Whereabouts => follow(JUAN_LOOP, WALK_FT_PER_SECOND, seconds);

/** The dog, `seconds` into its loop. */
export const dogWhereabouts = (seconds: number): Whereabouts => follow(DOG_LOOP, DOG_FT_PER_SECOND, seconds);

/**
 * What a radar reports for a person at `personFt`: their position in the
 * radar's own frame (mm, rounded, with a little noise), or null when it
 * can't see them. Radars only see their own room here; real ones see a bit
 * through doorways and thin walls.
 */
export function radarReading(radar: SampleRadar, person: Point | Whereabouts, noise: () => number): Point | null {
  const where: Whereabouts = "at" in person ? person : { floor: "main", at: person, stillFor: 0, onStairs: false };
  if (where.onStairs || where.floor !== radar.floor) return null;
  const personFt = where.at;
  const room = roomAt(personFt, where.floor);
  if (room?.areaId !== radar.areaId) return null;
  const sensor = sampleRadarSensor(radar);
  const floorMm = toMm(personFt);
  if (!inRadarView(floorMm, sensor)) return null;
  const local = floorToRadar(floorMm, sensor);
  return { x: Math.round(local.x + noise() * 40), y: Math.round(local.y + noise() * 40) };
}
