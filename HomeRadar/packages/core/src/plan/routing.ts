import { polygonBounds, type Point, type Rect } from "../geometry/index";
import type { Floor } from "./types";

/**
 * Where people can walk between rooms.
 *
 * Milestone 1 has no doors on the plan, so a doorway is guessed wherever two
 * rooms touch: in the middle of their shared wall. Rooms drawn by hand rarely
 * line up exactly, so walls within `toleranceMm` of each other count as
 * shared. Rooms are treated as their bounding rectangles.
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

function doorwayBetween(ra: Rect, rb: Rect, toleranceMm: number, minWidthMm: number): Point | null {
  // Negative gap = the intervals overlap by that much.
  const xGap = Math.max(ra.x, rb.x) - Math.min(ra.x + ra.width, rb.x + rb.width);
  const yGap = Math.max(ra.y, rb.y) - Math.min(ra.y + ra.height, rb.y + rb.height);
  const xMid = (Math.max(ra.x, rb.x) + Math.min(ra.x + ra.width, rb.x + rb.width)) / 2;
  const yMid = (Math.max(ra.y, rb.y) + Math.min(ra.y + ra.height, rb.y + rb.height)) / 2;

  const sideBySide = Math.abs(xGap) <= toleranceMm && -yGap >= minWidthMm;
  const stacked = Math.abs(yGap) <= toleranceMm && -xGap >= minWidthMm;
  const overlapping = xGap < -toleranceMm && yGap < -toleranceMm;

  // The midpoint of the shared stretch: on the shared wall for neighbours,
  // the middle of the overlap for rooms drawn on top of each other.
  if (sideBySide || stacked || overlapping) return { x: xMid, y: yMid };
  return null;
}

export function findDoorways(floor: Floor, options: DoorwayOptions = {}): Doorway[] {
  const toleranceMm = options.toleranceMm ?? DEFAULT_TOLERANCE_MM;
  const minWidthMm = options.minWidthMm ?? DEFAULT_MIN_WIDTH_MM;
  const bounds = floor.rooms.map((room) => polygonBounds(room.polygon));
  const doorways: Doorway[] = [];
  for (let i = 0; i < floor.rooms.length; i++) {
    for (let j = i + 1; j < floor.rooms.length; j++) {
      const at = doorwayBetween(bounds[i]!, bounds[j]!, toleranceMm, minWidthMm);
      if (at) doorways.push({ a: floor.rooms[i]!.id, b: floor.rooms[j]!.id, at });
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
