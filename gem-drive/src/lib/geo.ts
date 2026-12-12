// Small geometry helpers shared by the overlay, the city and the map.
// Local coordinates are metres: x = east, y = north. Heading is radians
// clockwise from north.

export const D2R = Math.PI / 180;
export const R_EARTH = 6371000;

export type LatLon = { lat: number; lon: number };
export type XY = { x: number; y: number };

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function angDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

export function llToXY(lat: number, lon: number, ref: LatLon): XY {
  return {
    x: (lon - ref.lon) * D2R * R_EARTH * Math.cos(ref.lat * D2R),
    y: (lat - ref.lat) * D2R * R_EARTH,
  };
}

export function xyToLL(x: number, y: number, ref: LatLon): LatLon {
  return {
    lat: ref.lat + y / R_EARTH / D2R,
    lon: ref.lon + x / (R_EARTH * Math.cos(ref.lat * D2R)) / D2R,
  };
}

export function haversine(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * D2R;
  const dLon = (b.lon - a.lon) * D2R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * D2R) * Math.cos(b.lat * D2R) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}

/** Deterministic pseudo-random number in [0, 1) for a given integer. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Seeded random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
