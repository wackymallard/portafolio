import {
  MM_PER_FOOT,
  floorToRadar,
  inRadarView,
  pointInPolygon,
  type Point,
  type RadarSensor,
} from "@homeradar/core";

/**
 * The sample house: one floor, 32 × 24 ft outside. It's both the picture in
 * docs/sample-plan.png and what the pretend Home Assistant simulates, so a
 * plan traced from the picture lines up with the pretend radars.
 *
 * Coordinates are feet from the top-left outside corner, y pointing down,
 * like the plan editor (which works in millimetres; see toMm).
 */

export const HOUSE_FT = { width: 32, height: 24 };

export interface SampleRoom {
  name: string;
  /** Home Assistant area id; rooms without one (the bath) aren't tracked. */
  areaId: string | null;
  polygon: Point[];
}

export const SAMPLE_ROOMS: SampleRoom[] = [
  { name: "Kitchen", areaId: "kitchen", polygon: [p(0, 0), p(11, 0), p(11, 12), p(0, 12)] },
  { name: "Living Room", areaId: "living_room", polygon: [p(11, 0), p(32, 0), p(32, 12), p(11, 12)] },
  { name: "Bedroom", areaId: "bedroom", polygon: [p(0, 12), p(15, 12), p(15, 24), p(0, 24)] },
  // L-shaped: the bath takes the bottom-right corner.
  { name: "Office", areaId: "office", polygon: [p(15, 12), p(32, 12), p(32, 17), p(26, 17), p(26, 24), p(15, 24)] },
  { name: "Bath", areaId: null, polygon: [p(26, 17), p(32, 17), p(32, 24), p(26, 24)] },
];

export interface SampleRadar {
  /** ESPHome device name; entities are sensor.<name with _>_target_N_x/y. */
  device: string;
  areaId: string;
  /** On the wall, feet. */
  at: Point;
  /** Facing into the room: 0 = right, 90 = down, 180 = left, 270 = up. */
  facingDeg: number;
}

export const SAMPLE_RADARS: SampleRadar[] = [
  { device: "kitchen-radar", areaId: "kitchen", at: p(5.5, 0), facingDeg: 90 },
  { device: "living-room-radar", areaId: "living_room", at: p(21.5, 0), facingDeg: 90 },
  { device: "bedroom-radar", areaId: "bedroom", at: p(7.5, 24), facingDeg: 270 },
  { device: "office-radar", areaId: "office", at: p(15, 18), facingDeg: 0 },
];

/** Door openings (feet), for the picture and for Juan's walk. */
export const SAMPLE_DOORS = {
  kitchenLiving: { wall: "x" as const, at: 11, from: 8, to: 10.75 },
  livingBedroom: { wall: "y" as const, at: 12, from: 11.75, to: 14.5 },
  livingOffice: { wall: "y" as const, at: 12, from: 17, to: 19.75 },
  officeBath: { wall: "x" as const, at: 26, from: 18.5, to: 21 },
  front: { wall: "x" as const, at: 32, from: 3, to: 6 },
};

/**
 * Juan's day, as a loop: where he stops (feet) and how long he stays (seconds).
 * Between stops he walks through the doors at about 1 m/s.
 */
export const JUAN_LOOP: { path: Point[]; stay: number }[] = [
  { path: [p(4.5, 6)], stay: 14 }, // kitchen counter
  { path: [p(9.5, 9.4), p(12.5, 9.4), p(20, 6.5)], stay: 16 }, // sofa
  { path: [p(13.1, 10.5), p(13.1, 13.5), p(7.5, 17.5)], stay: 14 }, // bedroom
  { path: [p(13.1, 13.5), p(13.1, 10.5), p(18.4, 10.5), p(18.4, 13.5), p(21, 15)], stay: 12 }, // office
  { path: [p(19.5, 20.5)], stay: 14 }, // office desk, round the corner of the L
  { path: [p(18.4, 13.5), p(18.4, 10.5), p(12.5, 9.4), p(9.5, 9.4)], stay: 0 }, // back to the kitchen
];

export const WALK_FT_PER_SECOND = 3.3;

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

/** The room Juan is in at a point (feet), or null in a doorway gap. */
export function roomAt(pt: Point): SampleRoom | null {
  return SAMPLE_ROOMS.find((room) => pointInPolygon(pt, room.polygon)) ?? null;
}

/** Where Juan is `seconds` into his loop, in feet. */
export function juanAt(seconds: number): Point {
  const legs: { from: Point; to: Point; duration: number }[] = [];
  let here = JUAN_LOOP[JUAN_LOOP.length - 1]!.path.at(-1)!;
  for (const stop of JUAN_LOOP) {
    for (const next of stop.path) {
      legs.push({ from: here, to: next, duration: Math.hypot(next.x - here.x, next.y - here.y) / WALK_FT_PER_SECOND });
      here = next;
    }
    if (stop.stay > 0) legs.push({ from: here, to: here, duration: stop.stay });
  }
  const total = legs.reduce((sum, leg) => sum + leg.duration, 0);
  let t = ((seconds % total) + total) % total;
  for (const leg of legs) {
    if (t <= leg.duration) {
      const k = leg.duration === 0 ? 1 : t / leg.duration;
      // A little sway so a standing person isn't perfectly still.
      const sway = leg.from === leg.to ? 0.25 : 0;
      return {
        x: leg.from.x + (leg.to.x - leg.from.x) * k + sway * Math.sin(seconds / 1.7),
        y: leg.from.y + (leg.to.y - leg.from.y) * k + sway * Math.cos(seconds / 2.3),
      };
    }
    t -= leg.duration;
  }
  return here;
}

/**
 * What a radar reports for a person at `personFt`: their position in the
 * radar's own frame (mm, rounded, with a little noise), or null when it
 * can't see them. Radars only see their own room here; real ones see a bit
 * through doorways and thin walls.
 */
export function radarReading(radar: SampleRadar, personFt: Point, noise: () => number): Point | null {
  const room = roomAt(personFt);
  if (room?.areaId !== radar.areaId) return null;
  const sensor = sampleRadarSensor(radar);
  const floorMm = toMm(personFt);
  if (!inRadarView(floorMm, sensor)) return null;
  const local = floorToRadar(floorMm, sensor);
  return { x: Math.round(local.x + noise() * 40), y: Math.round(local.y + noise() * 40) };
}
