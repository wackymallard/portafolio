import {
  add,
  cross,
  distance,
  dot,
  normalize,
  pointInPolygon,
  polygonBounds,
  polygonEdges,
  scale,
  sub,
  type Point,
  type Rect,
} from "../geometry/index";
import type { Floor, Room } from "./types";

/**
 * Where people can walk between rooms.
 *
 * There are no doors on the plan, so a doorway is guessed wherever two rooms
 * share a stretch of wall: in the middle of the longest shared stretch. Rooms
 * drawn by hand rarely line up exactly, so walls within `toleranceMm` of each
 * other count as shared. Rooms of any shape work, including L-shaped ones.
 */

export interface Doorway {
  a: string;
  b: string;
  at: Point;
}

export interface DoorwayOptions {
  /** Largest gap or overlap between two walls that still counts as shared. */
  toleranceMm?: number;
  /** Shortest shared wall that can hold a doorway. */
  minWidthMm?: number;
}

const DEFAULT_TOLERANCE_MM = 300;
const DEFAULT_MIN_WIDTH_MM = 600;
/** Walls within about 10° of each other count as running side by side. */
const PARALLEL_SIN = Math.sin((10 * Math.PI) / 180);

/** The longest stretch where a wall of room A runs along a wall of room B. */
function sharedWall(a: Room, b: Room, toleranceMm: number, minWidthMm: number): { at: Point; length: number } | null {
  let best: { at: Point; length: number } | null = null;
  for (const [a1, a2] of polygonEdges(a.polygon)) {
    const lengthA = distance(a1, a2);
    if (lengthA < minWidthMm) continue;
    const u = normalize(sub(a2, a1));
    const n = { x: -u.y, y: u.x };
    for (const [b1, b2] of polygonEdges(b.polygon)) {
      const ub = normalize(sub(b2, b1));
      if (Math.abs(cross(u, ub)) > PARALLEL_SIN) continue;
      // Both ends of B's wall must be close to the line of A's wall.
      const off1 = dot(sub(b1, a1), n);
      const off2 = dot(sub(b2, a1), n);
      if (Math.abs(off1) > toleranceMm || Math.abs(off2) > toleranceMm) continue;
      const t1 = dot(sub(b1, a1), u);
      const t2 = dot(sub(b2, a1), u);
      const lo = Math.max(0, Math.min(t1, t2));
      const hi = Math.min(lengthA, Math.max(t1, t2));
      const length = hi - lo;
      if (length < minWidthMm || (best && length <= best.length)) continue;
      const mid = (lo + hi) / 2;
      // Halfway between the two walls, in the middle of the shared stretch.
      const tB = (mid - t1) / (t2 - t1 || 1);
      const offset = off1 + (off2 - off1) * tB;
      best = { at: add(add(a1, scale(u, mid)), scale(n, offset / 2)), length };
    }
  }
  return best;
}

/** Rooms drawn on top of each other: the middle of their overlap, if it is inside both. */
function overlapDoorway(a: Room, b: Room, ra: Rect, rb: Rect, toleranceMm: number): Point | null {
  const xGap = Math.max(ra.x, rb.x) - Math.min(ra.x + ra.width, rb.x + rb.width);
  const yGap = Math.max(ra.y, rb.y) - Math.min(ra.y + ra.height, rb.y + rb.height);
  if (!(xGap < -toleranceMm && yGap < -toleranceMm)) return null;
  const mid = {
    x: (Math.max(ra.x, rb.x) + Math.min(ra.x + ra.width, rb.x + rb.width)) / 2,
    y: (Math.max(ra.y, rb.y) + Math.min(ra.y + ra.height, rb.y + rb.height)) / 2,
  };
  return pointInPolygon(mid, a.polygon) && pointInPolygon(mid, b.polygon) ? mid : null;
}

export function findDoorways(floor: Floor, options: DoorwayOptions = {}): Doorway[] {
  const toleranceMm = options.toleranceMm ?? DEFAULT_TOLERANCE_MM;
  const minWidthMm = options.minWidthMm ?? DEFAULT_MIN_WIDTH_MM;
  const bounds = floor.rooms.map((room) => polygonBounds(room.polygon));
  const doorways: Doorway[] = [];
  for (let i = 0; i < floor.rooms.length; i++) {
    for (let j = i + 1; j < floor.rooms.length; j++) {
      const a = floor.rooms[i]!;
      const b = floor.rooms[j]!;
      const ra = bounds[i]!;
      const rb = bounds[j]!;
      // Quick reject: bounding boxes further apart than the tolerance.
      if (
        ra.x > rb.x + rb.width + toleranceMm ||
        rb.x > ra.x + ra.width + toleranceMm ||
        ra.y > rb.y + rb.height + toleranceMm ||
        rb.y > ra.y + ra.height + toleranceMm
      ) {
        continue;
      }
      const at = sharedWall(a, b, toleranceMm, minWidthMm)?.at ?? overlapDoorway(a, b, ra, rb, toleranceMm);
      if (at) doorways.push({ a: a.id, b: b.id, at });
    }
  }
  return doorways;
}

export type RoomGraph = Map<string, { roomId: string; at: Point }[]>;

export function buildRoomGraph(floor: Floor, options?: DoorwayOptions): RoomGraph {
  const graph: RoomGraph = new Map(floor.rooms.map((r) => [r.id, []]));
  for (const d of findDoorways(floor, options)) {
    graph.get(d.a)?.push({ roomId: d.b, at: d.at });
    graph.get(d.b)?.push({ roomId: d.a, at: d.at });
  }
  return graph;
}

/**
 * The doorway points to pass through, in order, to get from one room to
 * another with the fewest room changes. Empty when the rooms are the same.
 * Null when no chain of touching rooms connects them.
 */
export function findRoute(graph: RoomGraph, fromRoomId: string, toRoomId: string): Point[] | null {
  if (fromRoomId === toRoomId) return [];
  const previous = new Map<string, { roomId: string; at: Point }>();
  const queue = [fromRoomId];
  const seen = new Set(queue);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of graph.get(current) ?? []) {
      if (seen.has(edge.roomId)) continue;
      seen.add(edge.roomId);
      previous.set(edge.roomId, { roomId: current, at: edge.at });
      if (edge.roomId === toRoomId) {
        const points: Point[] = [];
        let step: string = toRoomId;
        while (step !== fromRoomId) {
          const prev = previous.get(step)!;
          points.unshift(prev.at);
          step = prev.roomId;
        }
        return points;
      }
      queue.push(edge.roomId);
    }
  }
  return null;
}
