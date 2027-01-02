import { clamp, closestPointOnSegment, distance, polygonEdges, type Point } from "../geometry/index";
import type { Floor } from "./types";

/**
 * Where a corner lands when you drop it near something. Hand-drawn rooms
 * line up because corners stick to other rooms' corners and walls, line up
 * with the corner before them, and otherwise land on the grid.
 */

export interface SnapOptions {
  /** How close (mm) a corner or wall must be to pull the point onto it. */
  toleranceMm: number;
  /** Round coordinates that didn't snap to anything else to this step. */
  gridMm?: number;
  /** Ignore this room's corners and walls (the one being edited). */
  excludeRoomId?: string;
  /** More corners to stick to, e.g. the outline being drawn. */
  extraCorners?: readonly Point[];
  /** Line up horizontally or vertically with these points (the corners either side). */
  alignWith?: readonly Point[];
  /**
   * Stick to the floor's own outline (default true). Off when tracing a
   * picture, whose edge is just the edge of the picture, not a wall.
   */
  floorEdges?: boolean;
}

export type SnapKind = "corner" | "wall" | "align" | "grid" | "free";

export interface SnapResult {
  point: Point;
  kind: SnapKind;
  /** Lines to draw while dragging so you can see what it lined up with. */
  guides: Array<[Point, Point]>;
}

function floorCorners(floor: Floor): Point[] {
  return [
    { x: 0, y: 0 },
    { x: floor.widthMm, y: 0 },
    { x: floor.widthMm, y: floor.heightMm },
    { x: 0, y: floor.heightMm },
  ];
}

export function snapPoint(floor: Floor, raw: Point, options: SnapOptions): SnapResult {
  const p = { x: clamp(raw.x, 0, floor.widthMm), y: clamp(raw.y, 0, floor.heightMm) };
  const rooms = floor.rooms.filter((r) => r.id !== options.excludeRoomId);
  const tol = options.toleranceMm;

  // 1. Corners: other rooms', extra ones, and the floor's own.
  const outline = options.floorEdges === false ? [] : floorCorners(floor);
  const corners = [...rooms.flatMap((r) => r.polygon), ...(options.extraCorners ?? []), ...outline];
  let bestCorner: Point | null = null;
  let bestCornerDistance = tol;
  for (const c of corners) {
    const d = distance(p, c);
    if (d <= bestCornerDistance) {
      bestCorner = c;
      bestCornerDistance = d;
    }
  }
  if (bestCorner) return { point: { ...bestCorner }, kind: "corner", guides: [] };

  // 2. Walls: the nearest point on another room's outline or the floor's edge.
  const walls = [...rooms.flatMap((r) => polygonEdges(r.polygon)), ...(outline.length > 0 ? polygonEdges(outline) : [])];
  let bestWall: { point: Point; a: Point; b: Point } | null = null;
  let bestWallDistance = tol;
  for (const [a, b] of walls) {
    const hit = closestPointOnSegment(p, a, b);
    if (hit.distance <= bestWallDistance) {
      bestWall = { point: hit.point, a, b };
      bestWallDistance = hit.distance;
    }
  }

  // 3. Line up with neighbouring corners.
  let x = p.x;
  let y = p.y;
  let alignedX = false;
  let alignedY = false;
  const guides: Array<[Point, Point]> = [];
  for (const q of options.alignWith ?? []) {
    if (!alignedX && Math.abs(p.x - q.x) <= tol) {
      x = q.x;
      alignedX = true;
      guides.push([q, { x: q.x, y: p.y }]);
    }
    if (!alignedY && Math.abs(p.y - q.y) <= tol) {
      y = q.y;
      alignedY = true;
      guides.push([q, { x: p.x, y: q.y }]);
    }
  }

  const step = options.gridMm;
  const onGrid = (v: number) => (step && step > 0 ? Math.round(v / step) * step : v);

  if (bestWall) {
    // On a straight up-and-down or across wall, slide along it to the grid
    // (or to a neighbour it lines up with), so rooms come out in whole steps.
    const { point, a, b } = bestWall;
    if (Math.abs(a.x - b.x) < 1) {
      const along = alignedY ? y : clamp(onGrid(point.y), Math.min(a.y, b.y), Math.max(a.y, b.y));
      return { point: { x: a.x, y: along }, kind: "wall", guides: alignedY ? guides.filter(([g]) => g.y === y) : [] };
    }
    if (Math.abs(a.y - b.y) < 1) {
      const along = alignedX ? x : clamp(onGrid(point.x), Math.min(a.x, b.x), Math.max(a.x, b.x));
      return { point: { x: along, y: a.y }, kind: "wall", guides: alignedX ? guides.filter(([g]) => g.x === x) : [] };
    }
    return { point, kind: "wall", guides: [] };
  }

  // 4. The grid, for whatever didn't line up.
  if (step && step > 0) {
    if (!alignedX) x = clamp(Math.round(x / step) * step, 0, floor.widthMm);
    if (!alignedY) y = clamp(Math.round(y / step) * step, 0, floor.heightMm);
  }
  const kind: SnapKind = alignedX || alignedY ? "align" : step ? "grid" : "free";
  return { point: { x, y }, kind, guides };
}
