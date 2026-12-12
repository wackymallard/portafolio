// The GPS track model behind every drive: a smoothed centre line, timed
// samples along it, maneuvers and street names. Ported from the
// dashcam-hud prototype.

import { D2R, LatLon, XY, angDiff, clamp, llToXY, xyToLL } from '../geo';

export type PathPoint = { x: number; y: number; s: number };
export type Sample = { t: number; s: number; v: number };
export type StepType =
  | 'straight' | 'slight-left' | 'slight-right' | 'left' | 'right' | 'sharp-left' | 'sharp-right' | 'arrive';
export type Step = { s: number; type: StepType; street: string | null };
export type StreetRange = { s0: number; name: string; limit: number | null };

export type Track = {
  name: string;
  destination: string | null;
  ref: LatLon;
  /** Wall-clock time (ms since epoch) of track time t = 0. */
  startTime: number;
  path: PathPoint[];
  length: number;
  /** Sorted by time. Times are seconds; they do not have to start at 0. */
  samples: Sample[];
  steps: Step[];
  streets: StreetRange[] | null;
};

export type TrackState = {
  t: number; s: number; v: number; x: number; y: number; h: number; lat: number; lon: number;
  street: string | null; limit: number | null;
  next: Step; after: Step | null;
  distToNext: number; remaining: number; remainingTime: number;
  clock: Date; arrived: boolean;
};

export const startT = (tr: Track) => tr.samples[0].t;
export const endT = (tr: Track) => tr.samples[tr.samples.length - 1].t;
export const durationOf = (tr: Track) => endT(tr) - startT(tr);

function lowerBound<T>(arr: T[], key: keyof T, val: number): number {
  let lo = 0, hi = arr.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if ((arr[m][key] as unknown as number) <= val) lo = m; else hi = m;
  }
  return lo;
}

export function pointAt(tr: Track, s: number): XY {
  const p = tr.path;
  s = clamp(s, 0, tr.length);
  const i = lowerBound(p, 's', s);
  const a = p[i], b = p[Math.min(i + 1, p.length - 1)];
  const k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

export function headingAt(tr: Track, s: number): number {
  s = clamp(s, 4, Math.max(4, tr.length - 4));
  const a = pointAt(tr, s - 4), b = pointAt(tr, s + 4);
  return Math.atan2(b.x - a.x, b.y - a.y);
}

export type Pose = { x: number; y: number; h: number; s: number };

/** Like pointAt/headingAt, but continues straight past either end. */
export function poseAtExt(tr: Track, s: number): Pose {
  if (s > tr.length) {
    const h = headingAt(tr, tr.length), p = pointAt(tr, tr.length), d = s - tr.length;
    return { x: p.x + Math.sin(h) * d, y: p.y + Math.cos(h) * d, h, s };
  }
  if (s < 0) {
    const h = headingAt(tr, 0), p = pointAt(tr, 0);
    return { x: p.x + Math.sin(h) * s, y: p.y + Math.cos(h) * s, h, s };
  }
  const p = pointAt(tr, s);
  return { x: p.x, y: p.y, h: headingAt(tr, s), s };
}

export function classifyTurn(dh: number): Exclude<StepType, 'arrive'> {
  const a = Math.abs(dh) / D2R;
  const side = dh > 0 ? 'right' : 'left';
  if (a < 25) return 'straight';
  if (a < 60) return `slight-${side}`;
  if (a < 140) return side;
  return `sharp-${side}`;
}

const VERBS: Record<Exclude<StepType, 'arrive'>, string> = {
  'straight': 'Continue',
  'slight-left': 'Keep left', 'slight-right': 'Keep right',
  'left': 'Turn left', 'right': 'Turn right',
  'sharp-left': 'Sharp left', 'sharp-right': 'Sharp right',
};

export function instructionFor(step: Step, destination: string | null): string {
  if (step.type === 'arrive') return destination ? `Arrive at ${destination}` : 'Arrive at destination';
  const verb = VERBS[step.type];
  return step.street ? `${verb} onto ${step.street}` : verb;
}

export function stateAt(tr: Track, t: number): TrackState {
  const S = tr.samples;
  t = clamp(t, S[0].t, S[S.length - 1].t);
  const i = lowerBound(S, 't', t);
  const a = S[i], b = S[Math.min(i + 1, S.length - 1)];
  const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  const s = a.s + (b.s - a.s) * k;
  const v = a.v + (b.v - a.v) * k;
  const p = pointAt(tr, s);
  const h = headingAt(tr, s);
  const ll = xyToLL(p.x, p.y, tr.ref);

  let street: StreetRange | null = null;
  if (tr.streets) for (const st of tr.streets) if (st.s0 <= s) street = st;

  const next = tr.steps.find((st) => st.s > s + 1) || tr.steps[tr.steps.length - 1];
  const after = tr.steps[tr.steps.indexOf(next) + 1] || null;

  return {
    t, s, v, x: p.x, y: p.y, h, lat: ll.lat, lon: ll.lon,
    street: street ? street.name : null,
    limit: street ? street.limit : null,
    next, after,
    distToNext: Math.max(0, next.s - s),
    remaining: Math.max(0, tr.length - s),
    remainingTime: Math.max(0, S[S.length - 1].t - t),
    clock: new Date(tr.startTime + t * 1000),
    arrived: tr.length - s < 8,
  };
}

/** Track time at which the car reaches distance s. */
export function timeAtDistance(tr: Track, s: number): number {
  const S = tr.samples;
  if (s <= S[0].s) return S[0].t;
  for (let i = 1; i < S.length; i++) {
    if (S[i].s >= s) {
      const a = S[i - 1], b = S[i];
      return b.s > a.s ? a.t + ((s - a.s) / (b.s - a.s)) * (b.t - a.t) : a.t;
    }
  }
  return S[S.length - 1].t;
}

/* ------------------------------------------------------------------ */
/* Building tracks from a planned route                                */
/* ------------------------------------------------------------------ */

export type RouteSegment = { name: string; limit: number };

export type BuildOptions = {
  name: string;
  destination: string | null;
  ref: LatLon;
  startTime: number;
  /** How fast this driver drives relative to the limit (1 = at the limit). */
  driverFactor?: number;
  turnRadius?: number;
};

/**
 * Turn a route given as corner points into a drivable track: corners are
 * rounded, a realistic speed profile is simulated (slowing for turns,
 * accelerating out of them, stopping at the end), and maneuvers and
 * street names are attached.
 *
 * corners[i] -> corners[i+1] is driven on segments[i].
 */
export function buildTrackFromRoute(corners: XY[], segments: RouteSegment[], opt: BuildOptions): Track {
  const R = opt.turnRadius ?? 14;
  const factor = opt.driverFactor ?? 0.95;

  // Drop repeated points. Corners that do not change direction simply
  // produce no maneuver below.
  const pts: XY[] = [corners[0]];
  const segs: RouteSegment[] = [];
  for (let i = 1; i < corners.length; i++) {
    const prev = pts[pts.length - 1], cur = corners[i];
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.5) continue;
    pts.push(cur);
    segs.push(segments[i - 1]);
  }
  if (pts.length < 2) throw new Error('Route is too short');

  const path: PathPoint[] = [];
  const steps: Step[] = [];
  const streets: StreetRange[] = [{ s0: 0, name: segs[0].name, limit: segs[0].limit }];
  const caps: { s0: number; s1: number; v: number }[] = [];
  let s = 0;
  const push = (p: XY) => {
    const last = path[path.length - 1];
    if (last) {
      const d = Math.hypot(p.x - last.x, p.y - last.y);
      if (d < 0.05) return;
      s += d;
    }
    path.push({ x: p.x, y: p.y, s });
  };
  const line = (a: XY, b: XY) => {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.ceil(d / 2));
    for (let k = 0; k <= n; k++) push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  };

  let from = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const P = pts[i], A = pts[i - 1], B = pts[i + 1];
    const l1 = Math.hypot(P.x - A.x, P.y - A.y), l2 = Math.hypot(B.x - P.x, B.y - P.y);
    const d1 = { x: (P.x - A.x) / l1, y: (P.y - A.y) / l1 }, d2 = { x: (B.x - P.x) / l2, y: (B.y - P.y) / l2 };
    const dh = angDiff(Math.atan2(d2.x, d2.y), Math.atan2(d1.x, d1.y));
    const tlen = Math.min(R * Math.tan(Math.abs(dh) / 2), l1 * 0.45, l2 * 0.45);
    const c0 = { x: P.x - d1.x * tlen, y: P.y - d1.y * tlen };
    const c1 = { x: P.x + d2.x * tlen, y: P.y + d2.y * tlen };
    line(from, c0);
    const sStart = s;
    // Quadratic Bezier with the corner as control point approximates the arc.
    const n = Math.max(4, Math.ceil((tlen * 2) / 1.5));
    let sMid = s;
    for (let k = 1; k <= n; k++) {
      const u = k / n, w0 = (1 - u) ** 2, w1 = 2 * u * (1 - u), w2 = u * u;
      push({ x: w0 * c0.x + w1 * P.x + w2 * c1.x, y: w0 * c0.y + w1 * P.y + w2 * c1.y });
      if (k === Math.round(n / 2)) sMid = s;
    }
    const type = classifyTurn(dh);
    const nameChanges = segs[i].name !== segs[i - 1].name;
    if (type !== 'straight' || nameChanges) {
      steps.push({ s: sMid, type: type === 'straight' ? 'straight' : type, street: segs[i].name });
    }
    if (nameChanges) streets.push({ s0: sMid, name: segs[i].name, limit: segs[i].limit });
    if (type !== 'straight') caps.push({ s0: sStart, s1: s, v: Math.abs(dh) > 60 * D2R ? 5.5 : 9 });
    from = c1;
  }
  line(from, pts[pts.length - 1]);
  const length = s;
  steps.push({ s: length, type: 'arrive', street: null });

  const samples = simulateSpeed(length, (m) => {
    let st = streets[0];
    for (const z of streets) if (z.s0 <= m) st = z;
    return ((st.limit ?? 50) * factor) / 3.6;
  }, caps);

  return {
    name: opt.name, destination: opt.destination, ref: opt.ref, startTime: opt.startTime,
    path, length, samples, steps, streets,
  };
}

/** Simulate a driver along a route and return samples every 0.5 s. */
export function simulateSpeed(
  length: number,
  target: (m: number) => number,
  caps: { s0: number; s1: number; v: number }[],
): Sample[] {
  const L = Math.max(2, Math.round(length));
  const vmax = new Float64Array(L + 1);
  for (let m = 0; m <= L; m++) vmax[m] = target(m) * (1 + 0.035 * Math.sin(m / 85));
  for (const c of caps) for (let m = Math.floor(c.s0); m <= Math.ceil(c.s1) && m <= L; m++) vmax[m] = Math.min(vmax[m], c.v);
  vmax[L] = 0;
  const DEC = 2.2, ACC = 1.8;
  for (let m = L - 1; m >= 0; m--) vmax[m] = Math.min(vmax[m], Math.sqrt(vmax[m + 1] ** 2 + 2 * DEC));
  const vel = new Float64Array(L + 1);
  for (let m = 1; m <= L; m++) vel[m] = Math.min(vmax[m], Math.sqrt(vel[m - 1] ** 2 + 2 * ACC));
  const vAt = (d: number) => {
    const m = clamp(Math.floor(d), 0, L - 1), f = d - m;
    return vel[m] * (1 - f) + vel[m + 1] * f;
  };

  const samples: Sample[] = [{ t: 0, s: 0, v: 0 }];
  let t = 0, d = 0, nextSample = 0.5;
  const dt = 0.05;
  while (d < length - 0.3) {
    d = Math.min(length, d + Math.max(vAt(d), 0.4) * dt);
    t += dt;
    if (t >= nextSample) {
      samples.push({ t: +t.toFixed(2), s: d, v: vAt(d) });
      nextSample += 0.5;
    }
  }
  samples.push({ t: +(t + 0.5).toFixed(2), s: length, v: 0 });
  return samples;
}

/* ------------------------------------------------------------------ */
/* GPX import / export                                                 */
/* ------------------------------------------------------------------ */

function chaikin(pts: XY[], iterations: number): XY[] {
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    const next: XY[] = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i], b = out[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

function withDistances(pts: XY[]): PathPoint[] {
  let s = 0;
  return pts.map((p, i) => {
    if (i > 0) s += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    return { x: p.x, y: p.y, s };
  });
}

/** Find turns in a recorded track from changes in direction. */
export function detectTurns(tr: Track): Step[] {
  const found: { s: number; dh: number }[] = [];
  const span = 30;
  for (let s = span; s < tr.length - span; s += 4) {
    const p0 = pointAt(tr, s - span), p1 = pointAt(tr, s), p2 = pointAt(tr, s + span);
    const dh = angDiff(Math.atan2(p2.x - p1.x, p2.y - p1.y), Math.atan2(p1.x - p0.x, p1.y - p0.y));
    if (Math.abs(dh) > 22 * D2R) found.push({ s, dh });
  }
  const clusters: { s: number; dh: number }[] = [];
  for (const f of found) {
    const last = clusters[clusters.length - 1];
    if (last && f.s - last.s < 70) {
      if (Math.abs(f.dh) > Math.abs(last.dh)) Object.assign(last, f);
    } else {
      clusters.push({ ...f });
    }
  }
  return clusters
    .map((c) => ({ s: c.s, type: classifyTurn(angDiff(headingAt(tr, c.s + 45), headingAt(tr, c.s - 45))) as StepType, street: null }))
    .filter((st) => st.type !== 'straight');
}

const attr = (s: string, name: string) => {
  const m = s.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`));
  return m ? m[1] : null;
};

/** Parse a GPX file (track or route points). Works without a DOM. */
export function parseGpx(text: string, name: string): Track {
  const re = /<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
  const raw: { lat: number; lon: number; time: number; speed: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const body = m[3] || '';
    const time = body.match(/<time>\s*([^<]+?)\s*<\/time>/);
    const speed = body.match(/<(?:\w+:)?speed>\s*([^<]+?)\s*<\/(?:\w+:)?speed>/);
    raw.push({
      lat: parseFloat(attr(m[2], 'lat') ?? ''),
      lon: parseFloat(attr(m[2], 'lon') ?? ''),
      time: time ? Date.parse(time[1]) : NaN,
      speed: speed ? parseFloat(speed[1]) : NaN,
    });
  }
  const valid = raw.filter((p) => isFinite(p.lat) && isFinite(p.lon));
  if (valid.length < 2) throw new Error('No track points found in the GPX file');

  const ref = { lat: valid[0].lat, lon: valid[0].lon };
  const hasTime = valid.every((p) => isFinite(p.time));

  // Merge points that did not move (GPS jitter while stopped) but keep their timing.
  const pts: (XY & { times: typeof valid })[] = [];
  for (const p of valid) {
    const xy = llToXY(p.lat, p.lon, ref);
    const last = pts[pts.length - 1];
    if (last && Math.hypot(xy.x - last.x, xy.y - last.y) < 0.5) { last.times.push(p); continue; }
    pts.push({ ...xy, times: [p] });
  }
  if (pts.length < 2) throw new Error('The track does not move');

  const orig = withDistances(pts);
  const origLen = orig[orig.length - 1].s;
  const path = withDistances(chaikin(pts, 2));
  const length = path[path.length - 1].s;
  const scale = length / origLen;

  const t0 = hasTime ? valid[0].time : 0;
  const samples: Sample[] = [];
  pts.forEach((p, i) => {
    for (const r of p.times) {
      samples.push({ t: hasTime ? (r.time - t0) / 1000 : orig[i].s / 12, s: orig[i].s * scale, v: r.speed });
    }
  });
  samples.sort((a, b) => a.t - b.t);
  samples.forEach((smp, i) => {
    if (isFinite(smp.v)) return;
    const a = samples[Math.max(0, i - 2)], b = samples[Math.min(samples.length - 1, i + 2)];
    smp.v = b.t > a.t ? (b.s - a.s) / (b.t - a.t) : 0;
  });

  const tr: Track = {
    name, destination: null, ref,
    startTime: hasTime ? t0 : Date.now(),
    path, length, samples, streets: null, steps: [],
  };
  tr.steps = [...detectTurns(tr), { s: length, type: 'arrive', street: null }];
  return tr;
}

export function trackToGpx(tr: Track): string {
  const pts: string[] = [];
  let last = -Infinity;
  tr.samples.forEach((smp, i) => {
    if (smp.t - last < 1 && i !== tr.samples.length - 1) return;
    last = smp.t;
    const p = pointAt(tr, smp.s);
    const ll = xyToLL(p.x, p.y, tr.ref);
    const time = new Date(tr.startTime + smp.t * 1000).toISOString();
    pts.push(`      <trkpt lat="${ll.lat.toFixed(7)}" lon="${ll.lon.toFixed(7)}"><time>${time}</time><speed>${smp.v.toFixed(2)}</speed></trkpt>`);
  });
  const esc = tr.name.replace(/[<&>]/g, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Gem Drive" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${esc}</name>
    <trkseg>
${pts.join('\n')}
    </trkseg>
  </trk>
</gpx>
`;
}

/* ------------------------------------------------------------------ */
/* Privacy trimming                                                    */
/* ------------------------------------------------------------------ */

/**
 * Keep only the part of a track between distances s0 and s1. Used to hide
 * where a drive started (often someone's home) and to end it at the gem.
 * Sample times are kept unchanged so a video stays in sync.
 */
export function cropTrack(tr: Track, s0: number, s1: number): Track {
  s0 = clamp(s0, 0, tr.length);
  s1 = clamp(s1, s0 + 1, tr.length);
  const path: PathPoint[] = [];
  const p0 = pointAt(tr, s0);
  path.push({ x: p0.x, y: p0.y, s: 0 });
  for (const p of tr.path) if (p.s > s0 && p.s < s1) path.push({ x: p.x, y: p.y, s: p.s - s0 });
  const p1 = pointAt(tr, s1);
  path.push({ x: p1.x, y: p1.y, s: s1 - s0 });

  const t0 = timeAtDistance(tr, s0), t1 = timeAtDistance(tr, s1);
  const vAt = (t: number) => stateAt(tr, t).v;
  const samples: Sample[] = [{ t: t0, s: 0, v: vAt(t0) }];
  for (const smp of tr.samples) if (smp.t > t0 && smp.t < t1) samples.push({ t: smp.t, s: clamp(smp.s - s0, 0, s1 - s0), v: smp.v });
  samples.push({ t: t1, s: s1 - s0, v: s1 >= tr.length - 0.5 ? 0 : vAt(t1) });

  let streets: StreetRange[] | null = null;
  if (tr.streets) {
    streets = [];
    for (const st of tr.streets) {
      if (st.s0 <= s0) streets[0] = { ...st, s0: 0 };
      else if (st.s0 < s1) streets.push({ ...st, s0: st.s0 - s0 });
    }
    if (!streets[0]) streets = null;
  }

  const length = s1 - s0;
  const steps: Step[] = tr.steps
    .filter((st) => st.type !== 'arrive' && st.s > s0 + 5 && st.s < s1 - 5)
    .map((st) => ({ ...st, s: st.s - s0 }));
  steps.push({ s: length, type: 'arrive', street: null });

  return { ...tr, path, length, samples, steps, streets };
}

/** Closest distance along the track to a point. */
export function nearestS(tr: Track, p: XY): { s: number; dist: number } {
  let best = { s: 0, dist: Infinity };
  for (let i = 0; i < tr.path.length - 1; i++) {
    const a = tr.path[i], b = tr.path[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
    const u = L2 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / L2, 0, 1) : 0;
    const d = Math.hypot(a.x + dx * u - p.x, a.y + dy * u - p.y);
    if (d < best.dist) best = { s: a.s + (b.s - a.s) * u, dist: d };
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Street names for uploaded tracks                                    */
/* ------------------------------------------------------------------ */

export type StreetLookup = (p: XY, ref: LatLon) => { name: string; limit: number | null } | null;

/**
 * Add street names and speed limits to a recorded track using a map
 * lookup (the sample city today; OpenStreetMap later). Short blips, such
 * as crossing an intersection, are ignored.
 */
export function annotateStreets(tr: Track, lookup: StreetLookup): Track {
  const STEP = 5, MIN_RUN = 25;
  const runs: { s0: number; s1: number; name: string; limit: number | null }[] = [];
  for (let s = 0; s <= tr.length; s += STEP) {
    const hit = lookup(pointAt(tr, s), tr.ref);
    if (!hit) continue;
    const last = runs[runs.length - 1];
    if (last && last.name === hit.name) last.s1 = s;
    else runs.push({ s0: s, s1: s, name: hit.name, limit: hit.limit });
  }
  const kept = runs.filter((r) => r.s1 - r.s0 >= MIN_RUN);
  const merged: typeof kept = [];
  for (const r of kept) {
    const last = merged[merged.length - 1];
    if (last && last.name === r.name) last.s1 = r.s1; else merged.push({ ...r });
  }
  if (!merged.length) return tr;

  const streets: StreetRange[] = merged.map((r, i) => ({ s0: i === 0 ? 0 : r.s0, name: r.name, limit: r.limit }));
  const nameAt = (s: number) => {
    let cur: StreetRange | null = null;
    for (const st of streets) if (st.s0 <= s) cur = st;
    return cur ? cur.name : null;
  };
  const steps = tr.steps.map((st) => (st.type === 'arrive' ? st : { ...st, street: nameAt(st.s + 30) }));
  return { ...tr, streets, steps };
}
