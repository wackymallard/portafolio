import {
  add,
  closestPointOnSegment,
  normalize,
  normalizeDeg,
  pointInPolygon,
  polygonEdges,
  radToDeg,
  scale,
  sub,
  visualCentre,
  type Point,
} from "../geometry/index";
import { PlanEditError, slugify } from "./editor";
import { nearestRoom, roomAt } from "./queries";
import type { Floor, RadarSensor, Room, SensorPose } from "./types";

/** What an HLK-LD2450 covers: about 6 m (20 ft) out, 120° wide. */
export const LD2450_RANGE_MM = 6000;
export const LD2450_FOV_DEG = 120;

/** A radar sits this far inside the wall it is fixed to, so it lands in the right room. */
const WALL_INSET_MM = 40;
/** Dropped within this distance of a wall, a radar sticks to it. */
export const RADAR_WALL_SNAP_MM = 900;

/** "sensor.kitchen_radar" → "kitchen-radar" */
export function radarIdFor(entityPrefix: string): string {
  return slugify(entityPrefix.replace(/^sensor\./, "")) || "radar";
}

/** Where a radar from Home Assistant is placed, if it is on any floor. */
export function findPlacedRadar(floors: readonly Floor[], entityPrefix: string): { floor: Floor; sensor: RadarSensor } | undefined {
  for (const floor of floors) {
    const sensor = floor.sensors.find((s) => s.entityPrefix === entityPrefix);
    if (sensor) return { floor, sensor };
  }
  return undefined;
}

export interface WallPlacement {
  pose: SensorPose;
  roomId: string | null;
  /** False when no wall was close enough; the radar then faces the room's middle. */
  onWall: boolean;
}

/** The normal of edge a→b that points into `room`. */
function inwardNormal(a: Point, b: Point, room: Room): Point {
  const d = normalize(sub(b, a));
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const left = { x: d.y, y: -d.x };
  const probe = add(mid, scale(left, 60));
  return pointInPolygon(probe, room.polygon) ? left : { x: -left.x, y: -left.y };
}

/**
 * Where a radar dropped at `p` ends up: on the nearest wall (of the room it
 * was dropped in, if any), facing straight into that room. That is how the
 * LD2450 is meant to be mounted; turn it afterwards for a corner mount.
 */
export function snapRadarToWall(floor: Floor, p: Point, maxDistanceMm = RADAR_WALL_SNAP_MM): WallPlacement {
  const inside = roomAt(floor, p);
  const candidates = inside ? [inside] : floor.rooms;
  let best: { room: Room; a: Point; b: Point; point: Point; distance: number } | null = null;
  for (const room of candidates) {
    for (const [a, b] of polygonEdges(room.polygon)) {
      const hit = closestPointOnSegment(p, a, b);
      if (hit.distance <= maxDistanceMm && (!best || hit.distance < best.distance)) {
        best = { room, a, b, point: hit.point, distance: hit.distance };
      }
    }
  }
  if (best) {
    const n = inwardNormal(best.a, best.b, best.room);
    const pos = add(best.point, scale(n, WALL_INSET_MM));
    return {
      pose: { x: pos.x, y: pos.y, rotationDeg: normalizeDeg(Math.round(radToDeg(Math.atan2(n.y, n.x)))) },
      roomId: best.room.id,
      onWall: true,
    };
  }
  const room = inside ?? nearestRoom(floor, p);
  const centre = room ? visualCentre(room.polygon) : { x: floor.widthMm / 2, y: floor.heightMm / 2 };
  const facing = Math.hypot(centre.x - p.x, centre.y - p.y) < 1 ? 0 : radToDeg(Math.atan2(centre.y - p.y, centre.x - p.x));
  return { pose: { x: p.x, y: p.y, rotationDeg: normalizeDeg(Math.round(facing)) }, roomId: room?.id ?? null, onWall: false };
}

function roomIdForPose(floor: Floor, pose: SensorPose): string {
  const room = roomAt(floor, pose) ?? nearestRoom(floor, pose);
  if (!room) throw new PlanEditError("no-room", "Draw the rooms first, then place the radars.");
  return room.id;
}

/**
 * Puts a Home Assistant radar on a floor, or moves it there. A radar is on one
 * floor at most, so it is taken off any other floor.
 */
export function placeRadar(
  floors: readonly Floor[],
  floorId: string,
  entityPrefix: string,
  pose: SensorPose,
  options: { flipX?: boolean } = {},
): Floor[] {
  const previous = findPlacedRadar(floors, entityPrefix)?.sensor;
  return floors.map((floor) => {
    const others = floor.sensors.filter((s) => s.entityPrefix !== entityPrefix);
    if (floor.id !== floorId) return others.length === floor.sensors.length ? floor : { ...floor, sensors: others };
    const sensor: RadarSensor = {
      id: previous?.id ?? radarIdFor(entityPrefix),
      roomId: roomIdForPose(floor, pose),
      entityPrefix,
      pose: { x: pose.x, y: pose.y, rotationDeg: normalizeDeg(pose.rotationDeg) },
      flipX: options.flipX ?? previous?.flipX ?? false,
      rangeMm: previous?.rangeMm ?? LD2450_RANGE_MM,
      fovDeg: previous?.fovDeg ?? LD2450_FOV_DEG,
    };
    return { ...floor, sensors: [...others, sensor] };
  });
}

export function updateRadar(
  floor: Floor,
  sensorId: string,
  change: { pose?: SensorPose; flipX?: boolean },
): Floor {
  return {
    ...floor,
    sensors: floor.sensors.map((s) => {
      if (s.id !== sensorId) return s;
      const pose = change.pose
        ? { x: change.pose.x, y: change.pose.y, rotationDeg: normalizeDeg(change.pose.rotationDeg) }
        : s.pose;
      return {
        ...s,
        pose,
        roomId: change.pose ? roomIdForPose(floor, pose) : s.roomId,
        flipX: change.flipX ?? s.flipX,
      };
    }),
  };
}

export function removeRadar(floor: Floor, sensorId: string): Floor {
  return { ...floor, sensors: floor.sensors.filter((s) => s.id !== sensorId) };
}
