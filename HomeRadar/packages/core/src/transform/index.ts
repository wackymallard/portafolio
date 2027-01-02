import { add, degToRad, directionFromDeg, distance, dot, normalizeDeg, radToDeg, scale, sub, type Point } from "../geometry/index";
import type { RadarFrame, RadarTarget } from "../home/types";
import type { RadarSensor } from "../plan/types";

/**
 * Radar readings to floor plan coordinates.
 *
 * The LD2450 reports each target as (x, y) millimetres in its own frame:
 * y is the distance straight ahead, x is sideways. HomeRadar takes +x to be
 * the radar's right as it looks into the room; if a radar reports it the
 * other way round (or hangs upside down), `flipX` mirrors it. The placement
 * check in the app shows which is right: step sideways in front of the radar
 * and watch which way your dot moves.
 *
 * On the plan a sensor at s facing θ (0 = +x, clockwise because y points
 * down) has forward f = (cos θ, sin θ) and right r = (−sin θ, cos θ), so a
 * target lands at s + y·f + x·r.
 */

type Pose = Pick<RadarSensor, "pose" | "flipX">;

function axes(sensor: Pose): { forward: Point; right: Point } {
  const forward = directionFromDeg(sensor.pose.rotationDeg);
  return { forward, right: { x: -forward.y, y: forward.x } };
}

/** A target in the radar's frame → a point on the floor plan (mm). */
export function radarToFloor(target: { x: number; y: number }, sensor: Pose): Point {
  const { forward, right } = axes(sensor);
  const x = sensor.flipX ? -target.x : target.x;
  // Nothing can be behind the radar; some firmware reports y as negative.
  const y = Math.abs(target.y);
  return add(add(sensor.pose, scale(forward, y)), scale(right, x));
}

/** A point on the floor plan → where that radar would report it. The inverse of radarToFloor. */
export function floorToRadar(p: Point, sensor: Pose): { x: number; y: number } {
  const { forward, right } = axes(sensor);
  const d = sub(p, sensor.pose);
  const x = dot(d, right);
  return { x: sensor.flipX ? -x : x, y: dot(d, forward) };
}

/** True when a point is within the radar's range and field of view. */
export function inRadarView(p: Point, sensor: Pick<RadarSensor, "pose" | "rangeMm" | "fovDeg">): boolean {
  const d = distance(p, sensor.pose);
  if (d > sensor.rangeMm) return false;
  if (d < 1) return true;
  const bearing = radToDeg(Math.atan2(p.y - sensor.pose.y, p.x - sensor.pose.x));
  let off = normalizeDeg(bearing - sensor.pose.rotationDeg);
  if (off > 180) off -= 360;
  return Math.abs(off) <= sensor.fovDeg / 2;
}

/** The area a radar covers, as a fan-shaped polygon for drawing (apex first). */
export function radarCoverage(sensor: Pick<RadarSensor, "pose" | "rangeMm" | "fovDeg">, steps = 24): Point[] {
  const points: Point[] = [{ x: sensor.pose.x, y: sensor.pose.y }];
  const start = sensor.pose.rotationDeg - sensor.fovDeg / 2;
  for (let i = 0; i <= steps; i++) {
    const a = degToRad(start + (sensor.fovDeg * i) / steps);
    points.push({ x: sensor.pose.x + Math.cos(a) * sensor.rangeMm, y: sensor.pose.y + Math.sin(a) * sensor.rangeMm });
  }
  return points;
}

export interface PlacedTarget extends RadarTarget {
  /** Where the target is on the floor plan. */
  at: Point;
}

/** Every present target of a radar frame, placed on the plan. */
export function placeFrameTargets(frame: RadarFrame, sensor: Pose): PlacedTarget[] {
  if (!frame.available) return [];
  return frame.targets.map((t) => ({ ...t, at: radarToFloor(t, sensor) }));
}
