/**
 * 2D geometry on floor plan coordinates.
 *
 * Convention used everywhere in HomeRadar: millimetres, origin at the top-left
 * of the floor plan, x grows to the right and y grows downwards (the same as a
 * screen). Renderers scale with an SVG viewBox, so nothing here knows about
 * pixels.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const point = (x: number, y: number): Point => ({ x, y });

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });

export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

export const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });

export const length = (a: Point): number => Math.hypot(a.x, a.y);

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

export const lerpPoint = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** The rectangle spanned by two opposite corners, in either order. */
export function rectFromCorners(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** A rectangle as a clockwise polygon (on screen), starting at the top-left. */
export function rectToPolygon(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
}

export function polygonBounds(polygon: readonly Point[]): Rect {
  if (polygon.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** Signed area (shoelace). Positive when the polygon runs clockwise on screen. */
export function polygonSignedArea(polygon: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function polygonArea(polygon: readonly Point[]): number {
  return Math.abs(polygonSignedArea(polygon));
}

/** Area-weighted centroid. Falls back to the vertex average for degenerate shapes. */
export function polygonCentroid(polygon: readonly Point[]): Point {
  if (polygon.length === 0) return { x: 0, y: 0 };
  const area = polygonSignedArea(polygon);
  if (Math.abs(area) < 1e-9) {
    const sum = polygon.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return scale(sum, 1 / polygon.length);
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const cross = a.x * b.y - b.x * a.y;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  return { x: cx / (6 * area), y: cy / (6 * area) };
}

/** Even-odd ray casting. Points exactly on an edge may land either side. */
export function pointInPolygon(p: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const crosses = a.y > p.y !== b.y > p.y;
    if (crosses && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

export function insetRect(r: Rect, by: number): Rect {
  const dx = Math.min(by, r.width / 2);
  const dy = Math.min(by, r.height / 2);
  return { x: r.x + dx, y: r.y + dy, width: r.width - 2 * dx, height: r.height - 2 * dy };
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// --- Polygons drawn by hand (milestone 3) -----------------------------------

export const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;

/** z of the 3D cross product: positive when b turns clockwise from a on screen. */
export const cross = (a: Point, b: Point): number => a.x * b.y - a.y * b.x;

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;

/** An angle folded into [0, 360). */
export function normalizeDeg(deg: number): number {
  const d = deg % 360;
  return d < 0 ? d + 360 : d === 0 ? 0 : d;
}

/** The unit vector pointing at `deg` (0 = +x, clockwise on screen). */
export function directionFromDeg(deg: number): Point {
  const r = degToRad(deg);
  return { x: Math.cos(r), y: Math.sin(r) };
}

export function normalize(v: Point): Point {
  const len = Math.hypot(v.x, v.y);
  return len === 0 ? { x: 0, y: 0 } : { x: v.x / len, y: v.y / len };
}

export interface SegmentHit {
  point: Point;
  /** 0 at `a`, 1 at `b`. */
  t: number;
  distance: number;
}

export function closestPointOnSegment(p: Point, a: Point, b: Point): SegmentHit {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 === 0 ? 0 : clamp(dot(sub(p, a), ab) / len2, 0, 1);
  const point = { x: a.x + ab.x * t, y: a.y + ab.y * t };
  return { point, t, distance: distance(p, point) };
}

/** Each edge of a closed polygon as [start, end]. */
export function polygonEdges(polygon: readonly Point[]): Array<[Point, Point]> {
  return polygon.map((p, i) => [p, polygon[(i + 1) % polygon.length]!] as [Point, Point]);
}

function orientation(a: Point, b: Point, c: Point): number {
  const v = cross(sub(b, a), sub(c, a));
  return Math.abs(v) < 1e-9 ? 0 : v > 0 ? 1 : -1;
}

function onSegment(a: Point, b: Point, p: Point): boolean {
  return (
    Math.min(a.x, b.x) - 1e-9 <= p.x &&
    p.x <= Math.max(a.x, b.x) + 1e-9 &&
    Math.min(a.y, b.y) - 1e-9 <= p.y &&
    p.y <= Math.max(a.y, b.y) + 1e-9
  );
}

/** True when segments a1–a2 and b1–b2 touch or cross anywhere, ends included. */
export function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean {
  const o1 = orientation(a1, a2, b1);
  const o2 = orientation(a1, a2, b2);
  const o3 = orientation(b1, b2, a1);
  const o4 = orientation(b1, b2, a2);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a1, a2, b1)) return true;
  if (o2 === 0 && onSegment(a1, a2, b2)) return true;
  if (o3 === 0 && onSegment(b1, b2, a1)) return true;
  if (o4 === 0 && onSegment(b1, b2, a2)) return true;
  return false;
}

/**
 * A polygon whose edges never cross or touch except where neighbouring edges
 * share a corner. Rooms must be simple so "which room is this point in" has
 * one answer.
 */
export function polygonIsSimple(polygon: readonly Point[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  const edges = polygonEdges(polygon);
  for (const [a, b] of edges) if (distance(a, b) < 1e-6) return false;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const adjacent = j === i + 1 || (i === 0 && j === n - 1);
      const [a1, a2] = edges[i]!;
      const [b1, b2] = edges[j]!;
      if (adjacent) {
        // Neighbours share one corner; they must not fold back over each other.
        const shared = j === i + 1 ? a2 : a1;
        const otherA = j === i + 1 ? a1 : a2;
        const otherB = j === i + 1 ? b2 : b1;
        if (orientation(otherA, shared, otherB) === 0 && dot(sub(otherA, shared), sub(otherB, shared)) > 0) return false;
        continue;
      }
      if (segmentsIntersect(a1, a2, b1, b2)) return false;
    }
  }
  return true;
}

export function polygonIsConvex(polygon: readonly Point[]): boolean {
  const n = polygon.length;
  if (n < 3) return false;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const o = orientation(polygon[i]!, polygon[(i + 1) % n]!, polygon[(i + 2) % n]!);
    if (o === 0) continue;
    if (sign === 0) sign = o;
    else if (o !== sign) return false;
  }
  return true;
}

/** Shortest distance from a point to the polygon's outline. */
export function distanceToPolygonEdge(p: Point, polygon: readonly Point[]): number {
  let best = Infinity;
  for (const [a, b] of polygonEdges(polygon)) best = Math.min(best, closestPointOnSegment(p, a, b).distance);
  return best;
}

/**
 * The point inside a polygon farthest from its walls ("pole of
 * inaccessibility", after Mapbox's polylabel). Unlike the centroid it is always
 * inside, so an L-shaped room gets its marker in the room rather than in the
 * corner it wraps around.
 */
export function visualCentre(polygon: readonly Point[], precisionMm = 10): Point {
  if (polygon.length < 3) return polygonCentroid(polygon);
  const bounds = polygonBounds(polygon);
  const cellSize = Math.min(bounds.width, bounds.height);
  if (cellSize <= 0) return polygonCentroid(polygon);

  type Cell = { x: number; y: number; h: number; d: number; max: number };
  const signedDistance = (x: number, y: number): number => {
    const d = distanceToPolygonEdge({ x, y }, polygon);
    return pointInPolygon({ x, y }, polygon) ? d : -d;
  };
  const makeCell = (x: number, y: number, h: number): Cell => {
    const d = signedDistance(x, y);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };

  const queue: Cell[] = [];
  let h = cellSize / 2;
  for (let x = bounds.x; x < bounds.x + bounds.width; x += cellSize) {
    for (let y = bounds.y; y < bounds.y + bounds.height; y += cellSize) {
      queue.push(makeCell(x + h, y + h, h));
    }
  }
  const centroid = polygonCentroid(polygon);
  let best = makeCell(centroid.x, centroid.y, 0);
  const boxCentre = makeCell(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, 0);
  if (boxCentre.d > best.d) best = boxCentre;

  let guard = 0;
  while (queue.length > 0 && guard++ < 20_000) {
    // Take the most promising cell (largest possible distance).
    let index = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i]!.max > queue[index]!.max) index = i;
    const cell = queue.splice(index, 1)[0]!;
    if (cell.d > best.d) best = cell;
    if (cell.max - best.d <= precisionMm) continue;
    h = cell.h / 2;
    queue.push(makeCell(cell.x - h, cell.y - h, h));
    queue.push(makeCell(cell.x + h, cell.y - h, h));
    queue.push(makeCell(cell.x - h, cell.y + h, h));
    queue.push(makeCell(cell.x + h, cell.y + h, h));
  }
  return { x: best.x, y: best.y };
}

/**
 * True when the straight line from a to b stays inside the polygon. Points
 * within `toleranceMm` outside the outline still count as inside.
 */
export function segmentInsidePolygon(a: Point, b: Point, polygon: readonly Point[], toleranceMm = 1): boolean {
  const samples = Math.max(2, Math.ceil(distance(a, b) / 100));
  for (let i = 1; i < samples; i++) {
    const p = lerpPoint(a, b, i / samples);
    if (!pointInPolygon(p, polygon) && distanceToPolygonEdge(p, polygon) > toleranceMm) return false;
  }
  return true;
}

export function snapToGrid(p: Point, step: number): Point {
  return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
}

export function translatePolygon(polygon: readonly Point[], dx: number, dy: number): Point[] {
  return polygon.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/** True for a four-cornered polygon whose sides run along the x and y axes. */
export function isAxisAlignedRect(polygon: readonly Point[], toleranceMm = 1): boolean {
  if (polygon.length !== 4) return false;
  return polygonEdges(polygon).every(([a, b]) => Math.abs(a.x - b.x) <= toleranceMm || Math.abs(a.y - b.y) <= toleranceMm);
}
