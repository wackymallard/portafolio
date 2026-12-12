// A small made-up city used for the sample data, so every sample drive
// follows real streets on the map. It is a 10 x 10 grid of avenues
// (north-south) and streets (east-west) with one diagonal boulevard, a bay
// to the east and a few parks.

import { LatLon, XY, xyToLL } from '../geo';
import { RouteSegment } from '../hud/track';

export const CITY_NAME = 'Mallard Bay';
export const CITY_REF: LatLon = { lat: 44.95, lon: -123.05 };
export const BLOCK = 240;
export const N = 10;

export const AVENUES = ['Alder Ave', 'Birch Ave', 'Cedar Ave', 'Dogwood Ave', 'Elm Ave', 'Fir Ave', 'Hawthorn Ave', 'Juniper Ave', 'Laurel Ave', 'Magnolia Ave'];
export const STREETS = ['Harbor St', 'Mill St', 'Union St', 'Canal St', 'Market St', 'Grant St', 'Hillcrest St', 'Ridge St', 'Summit St', 'Crown St'];
export const BLVD = 'Bay Blvd';

export type NodeId = number;
export type Edge = { a: NodeId; b: NodeId; name: string; limit: number; kind: 'avenue' | 'street' | 'blvd'; length: number };

const ORIGIN = ((N - 1) * BLOCK) / 2;

export const nodeId = (i: number, j: number): NodeId => j * N + i;
export const nodeIJ = (id: NodeId) => ({ i: id % N, j: Math.floor(id / N) });
export const nodeXY = (id: NodeId): XY => {
  const { i, j } = nodeIJ(id);
  return { x: i * BLOCK - ORIGIN, y: j * BLOCK - ORIGIN };
};

function avenueLimit(i: number) { return i === 4 ? 50 : i === 0 || i === 9 ? 40 : 30; }
function streetLimit(j: number) { return j === 4 ? 50 : j === 0 ? 40 : 30; }

function buildEdges(): Edge[] {
  const edges: Edge[] = [];
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      if (i < N - 1) edges.push({ a: nodeId(i, j), b: nodeId(i + 1, j), name: STREETS[j], limit: streetLimit(j), kind: 'street', length: BLOCK });
      if (j < N - 1) edges.push({ a: nodeId(i, j), b: nodeId(i, j + 1), name: AVENUES[i], limit: avenueLimit(i), kind: 'avenue', length: BLOCK });
      if (i < N - 1 && j < N - 1 && i === j) {
        edges.push({ a: nodeId(i, j), b: nodeId(i + 1, j + 1), name: BLVD, limit: 60, kind: 'blvd', length: BLOCK * Math.SQRT2 });
      }
    }
  }
  return edges;
}

export const EDGES = buildEdges();
const ADJ: { to: NodeId; edge: Edge }[][] = Array.from({ length: N * N }, () => []);
for (const e of EDGES) {
  ADJ[e.a].push({ to: e.b, edge: e });
  ADJ[e.b].push({ to: e.a, edge: e });
}

export function findEdge(a: NodeId, b: NodeId): Edge | undefined {
  return ADJ[a].find((x) => x.to === b)?.edge;
}

/** Where a place sits: on the edge a -> b, a fraction f of the way along. */
export type EdgeSpot = { a: NodeId; b: NodeId; f: number };

export function spotXY(spot: EdgeSpot): XY {
  const A = nodeXY(spot.a), B = nodeXY(spot.b);
  return { x: A.x + (B.x - A.x) * spot.f, y: A.y + (B.y - A.y) * spot.f };
}
export const spotLatLon = (spot: EdgeSpot): LatLon => {
  const p = spotXY(spot);
  return xyToLL(p.x, p.y, CITY_REF);
};

/** A human-readable address such as "Mill St near Cedar Ave". */
export function spotAddress(spot: EdgeSpot): string {
  const e = findEdge(spot.a, spot.b);
  if (!e) return CITY_NAME;
  const nearNode = spot.f < 0.5 ? spot.a : spot.b;
  const cross = ADJ[nearNode].map((x) => x.edge.name).find((n) => n !== e.name);
  return cross ? `${e.name} near ${cross}` : e.name;
}

/**
 * Fastest route between two intersections, with a penalty for every turn
 * so routes look like what a person would drive.
 */
export function route(from: NodeId, to: NodeId): { nodes: NodeId[]; edges: Edge[]; cost: number } {
  const TURN_PENALTY = 14; // seconds
  type State = { node: NodeId; via: string | null };
  const key = (s: State) => `${s.node}|${s.via}`;
  const dist = new Map<string, number>();
  const prev = new Map<string, { state: State; edge: Edge } | null>();
  const start: State = { node: from, via: null };
  dist.set(key(start), 0);
  prev.set(key(start), null);
  const open: { state: State; d: number }[] = [{ state: start, d: 0 }];
  let goal: State | null = null;

  while (open.length) {
    open.sort((a, b) => a.d - b.d);
    const { state, d } = open.shift()!;
    if (d > (dist.get(key(state)) ?? Infinity)) continue;
    if (state.node === to) { goal = state; break; }
    for (const { to: nb, edge } of ADJ[state.node]) {
      const travel = edge.length / (edge.limit / 3.6);
      const turn = state.via && state.via !== edge.name ? TURN_PENALTY : 0;
      const next: State = { node: nb, via: edge.name };
      const nd = d + travel + turn;
      if (nd < (dist.get(key(next)) ?? Infinity)) {
        dist.set(key(next), nd);
        prev.set(key(next), { state, edge });
        open.push({ state: next, d: nd });
      }
    }
  }
  if (!goal) throw new Error('No route');

  const nodes: NodeId[] = [];
  const edges: Edge[] = [];
  let cur: State | null = goal;
  while (cur) {
    nodes.unshift(cur.node);
    const p = prev.get(key(cur));
    if (p) edges.unshift(p.edge);
    cur = p ? p.state : null;
  }
  return { nodes, edges, cost: dist.get(key(goal))! };
}

/** Route from an intersection to a place, ending exactly at the place. */
export function routeToSpot(from: NodeId, spot: EdgeSpot): { corners: XY[]; segments: RouteSegment[] } {
  const edge = findEdge(spot.a, spot.b);
  if (!edge) throw new Error('Spot is not on a street');
  const target = spotXY(spot);
  const viaA = route(from, spot.a), viaB = route(from, spot.b);
  const partA = edge.length * spot.f, partB = edge.length * (1 - spot.f);
  const speed = edge.limit / 3.6;
  // Avoid driving through the place and coming back.
  const usesEdge = (r: ReturnType<typeof route>) => r.edges.some((e) => e === edge);
  const costA = usesEdge(viaA) ? Infinity : viaA.cost + partA / speed;
  const costB = usesEdge(viaB) ? Infinity : viaB.cost + partB / speed;
  const best = costA <= costB ? viaA : viaB;

  const corners = best.nodes.map(nodeXY);
  const segments: RouteSegment[] = best.edges.map((e) => ({ name: e.name, limit: e.limit }));
  corners.push(target);
  segments.push({ name: edge.name, limit: edge.limit });
  return { corners, segments };
}

/* ------------------------------------------------------------------ */
/* Map shapes (GeoJSON in longitude/latitude)                          */
/* ------------------------------------------------------------------ */

const ll = (p: XY): [number, number] => {
  const q = xyToLL(p.x, p.y, CITY_REF);
  return [q.lon, q.lat];
};

export function cityGeoJSON() {
  const streets = EDGES.map((e) => ({
    type: 'Feature' as const,
    properties: { name: e.name, kind: e.kind },
    geometry: { type: 'LineString' as const, coordinates: [ll(nodeXY(e.a)), ll(nodeXY(e.b))] },
  }));

  // Bay along the east side with a wavy shoreline.
  const shoreX = ORIGIN + 90;
  const shore: XY[] = [];
  for (let y = -ORIGIN - 600; y <= ORIGIN + 600; y += 60) shore.push({ x: shoreX + 30 * Math.sin(y / 170) + 20 * Math.sin(y / 61), y });
  const water = [...shore, { x: shoreX + 2500, y: ORIGIN + 600 }, { x: shoreX + 2500, y: -ORIGIN - 600 }, shore[0]].map(ll);

  const block = (i: number, j: number, w = 1, h = 1) => {
    const p = (dx: number, dy: number) => ll({ x: (i + dx) * BLOCK - ORIGIN, y: (j + dy) * BLOCK - ORIGIN });
    const m = 18 / BLOCK;
    return [p(m, m), p(w - m, m), p(w - m, h - m), p(m, h - m), p(m, m)];
  };
  const parks = [block(1, 6, 2, 1), block(6, 2), block(7, 7, 1, 2), block(3, 1)];

  return {
    streets: { type: 'FeatureCollection' as const, features: streets },
    water: { type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [water] } },
    parks: {
      type: 'FeatureCollection' as const,
      features: parks.map((ring) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [ring] } })),
    },
  };
}

export function cityBounds(): [[number, number], [number, number]] {
  const sw = ll({ x: -ORIGIN - 120, y: -ORIGIN - 120 });
  const ne = ll({ x: ORIGIN + 220, y: ORIGIN + 120 });
  return [sw, ne];
}

export const CITY_CENTER: LatLon = xyToLL(0, 0, CITY_REF);

/** Nearest street position to a point, for naming new places. */
export function nearestSpot(p: XY): { spot: EdgeSpot; dist: number } {
  let best = { spot: { a: EDGES[0].a, b: EDGES[0].b, f: 0 }, dist: Infinity };
  for (const e of EDGES) {
    const A = nodeXY(e.a), B = nodeXY(e.b);
    const dx = B.x - A.x, dy = B.y - A.y;
    const f = Math.max(0, Math.min(1, ((p.x - A.x) * dx + (p.y - A.y) * dy) / (dx * dx + dy * dy)));
    const d = Math.hypot(A.x + dx * f - p.x, A.y + dy * f - p.y);
    if (d < best.dist) best = { spot: { a: e.a, b: e.b, f }, dist: d };
  }
  return best;
}

/** Street name and limit at a point (in any local frame), if it is on a sample-city street. */
export function cityStreetAt(p: XY, ref: LatLon): { name: string; limit: number } | null {
  const ll = xyToLL(p.x, p.y, ref);
  const R = 6371000, D = Math.PI / 180;
  const c = { x: (ll.lon - CITY_REF.lon) * D * R * Math.cos(CITY_REF.lat * D), y: (ll.lat - CITY_REF.lat) * D * R };
  const near = nearestSpot(c);
  if (near.dist > 25) return null;
  const e = findEdge(near.spot.a, near.spot.b);
  return e ? { name: e.name, limit: e.limit } : null;
}
