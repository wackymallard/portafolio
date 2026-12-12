'use strict';
/*
 * Dash Cam HUD
 * Draws speed, location, a minimap and turn-by-turn directions (including
 * perspective arrows painted on the road) over a dash cam video.
 *
 * Without a video it renders a synthetic driving scene from a generated
 * sample drive, so everything can be tried without any data.
 *
 * Coordinates: tracks are converted to a local flat frame in metres
 * (x = east, y = north). Heading is radians clockwise from north.
 */

const W = 1280, H = 720;
const D2R = Math.PI / 180;
const R_EARTH = 6371000;
const LANE = 1.75;       // camera sits this far right of the road centre line (right-hand traffic)
const ROAD_HALF = 3.6;   // half road width in metres
const NEAR = 1.2;        // near clip plane in metres
const CAM_H = 1.35;      // camera height above the road in metres
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d');
const video = document.createElement('video');
video.playsInline = true;
video.preload = 'auto';

const state = {
  track: null,
  sampleTrack: null,
  mode: 'sample',       // 'sample' = synthetic scene, 'video' = user video
  t: 0,
  playing: false,
  rate: 1,
  offset: 0,
  units: 'metric',
  horizon: 0.46,
  layers: { arrows: true, banner: true, speed: true, info: true, trip: true, minimap: true },
  recorder: null,
};

/* ------------------------------------------------------------------ */
/* Math & geo helpers                                                  */
/* ------------------------------------------------------------------ */

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function angDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

function llToXY(lat, lon, ref) {
  return {
    x: (lon - ref.lon) * D2R * R_EARTH * Math.cos(ref.lat * D2R),
    y: (lat - ref.lat) * D2R * R_EARTH,
  };
}

function xyToLL(x, y, ref) {
  return {
    lat: ref.lat + y / R_EARTH / D2R,
    lon: ref.lon + x / (R_EARTH * Math.cos(ref.lat * D2R)) / D2R,
  };
}

// Deterministic pseudo-random in [0, 1) for scenery placement.
function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function mix(c1, c2, k) {
  k = clamp(k, 0, 1);
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return `rgb(${r},${g},${b})`;
}

/* ------------------------------------------------------------------ */
/* Track model                                                         */
/* ------------------------------------------------------------------ */
/*
 * track = {
 *   name, destination, ref:{lat,lon}, startTime: Date,
 *   path:    [{x, y, s}]      centre line, s = distance along it (m)
 *   length:  total metres
 *   samples: [{t, s, v}]      time (s) -> distance (m) and speed (m/s)
 *   duration
 *   steps:   [{s, type, street}]   maneuvers, last one is 'arrive'
 *   streets: [{s0, name, limit}]   optional, limit in km/h
 * }
 */

function lowerBound(arr, key, val) {
  let lo = 0, hi = arr.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (arr[m][key] <= val) lo = m; else hi = m;
  }
  return lo;
}

function pointAt(tr, s) {
  const p = tr.path;
  s = clamp(s, 0, tr.length);
  const i = lowerBound(p, 's', s);
  const a = p[i], b = p[Math.min(i + 1, p.length - 1)];
  const k = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

function headingAt(tr, s) {
  s = clamp(s, 4, Math.max(4, tr.length - 4));
  const a = pointAt(tr, s - 4), b = pointAt(tr, s + 4);
  return Math.atan2(b.x - a.x, b.y - a.y);
}

// Like pointAt/headingAt but continues straight past either end of the
// track, so the drawn road does not stop abruptly at the destination.
function poseAtExt(tr, s) {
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

function classifyTurn(dh) {
  const a = Math.abs(dh) / D2R;
  const side = dh > 0 ? 'right' : 'left';
  if (a < 25) return 'straight';
  if (a < 60) return 'slight-' + side;
  if (a < 140) return side;
  return 'sharp-' + side;
}

function instructionFor(step, tr) {
  if (step.type === 'arrive') return tr.destination ? `Arrive at ${tr.destination}` : 'Arrive at destination';
  const verb = {
    'straight': 'Continue',
    'slight-left': 'Keep left', 'slight-right': 'Keep right',
    'left': 'Turn left', 'right': 'Turn right',
    'sharp-left': 'Sharp left', 'sharp-right': 'Sharp right',
  }[step.type];
  return step.street ? `${verb} onto ${step.street}` : verb;
}

// Everything the overlay needs at track time t (seconds).
function stateAt(tr, t) {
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

  let street = null;
  if (tr.streets) for (const st of tr.streets) if (st.s0 <= s) street = st;

  const next = tr.steps.find((st) => st.s > s + 1) || tr.steps[tr.steps.length - 1];
  const nextIndex = tr.steps.indexOf(next);
  const after = tr.steps[nextIndex + 1] || null;

  return {
    t, s, v, x: p.x, y: p.y, h, lat: ll.lat, lon: ll.lon,
    street: street ? street.name : null,
    limit: street ? street.limit : null,
    next, after,
    distToNext: Math.max(0, next.s - s),
    remaining: Math.max(0, tr.length - s),
    remainingTime: Math.max(0, S[S.length - 1].t - t),
    clock: new Date(tr.startTime.getTime() + (t - S[0].t) * 1000),
    arrived: tr.length - s < 8,
  };
}

/* ------------------------------------------------------------------ */
/* Sample drive                                                        */
/* ------------------------------------------------------------------ */

function buildSampleTrack() {
  // A made-up ~3.2 km drive. Each leg is a street; legs are joined by turns.
  const legs = [
    { name: 'Harbor Rd',   h: 0,   len: 450,  limit: 50, factor: 0.92 },
    { name: 'Maple Ave',   h: 90,  len: 700,  limit: 60, factor: 0.93 },
    { name: 'Ridge Blvd',  h: 20,  hEnd: 50, len: 1200, limit: 70, factor: 1.13 }, // driver speeds a little here
    { name: 'Oak St',      h: 140, len: 450,  limit: 40, factor: 0.95 },
    { name: 'Lakeview Dr', h: 105, len: 380,  limit: 40, factor: 0.85 },
  ];
  const TURN_RADIUS = 14;

  const path = [];
  const steps = [];
  const streets = [];
  const caps = []; // speed caps through turns
  let x = 0, y = 0, s = 0, h = legs[0].h * D2R;
  path.push({ x, y, s });
  const advance = () => {
    x += Math.sin(h); y += Math.cos(h); s += 1;
    path.push({ x, y, s });
  };

  legs.forEach((leg, i) => {
    const h0 = leg.h * D2R, h1 = (leg.hEnd ?? leg.h) * D2R;
    if (i === 0) {
      streets.push({ s0: 0, name: leg.name, limit: leg.limit });
    } else {
      const dh = angDiff(h0, h);
      const n = Math.max(4, Math.round(TURN_RADIUS * Math.abs(dh)));
      const sStart = s;
      for (let k = 0; k < n; k++) { h += dh / n; advance(); }
      const mid = (sStart + s) / 2;
      steps.push({ s: mid, type: classifyTurn(dh), street: leg.name });
      streets.push({ s0: mid, name: leg.name, limit: leg.limit });
      caps.push({ s0: sStart, s1: s, v: Math.abs(dh) > 60 * D2R ? 5.5 : 9 });
    }
    for (let k = 0; k < leg.len; k++) {
      h = h0 + (h1 - h0) * (k / leg.len);
      advance();
    }
  });
  const length = s;
  steps.push({ s: length, type: 'arrive', street: null });

  // Speed profile: target speed per metre, limited by turns, braking and acceleration.
  const L = Math.round(length);
  const vmax = new Float64Array(L + 1);
  for (let m = 0; m <= L; m++) {
    let st = streets[0];
    for (const z of streets) if (z.s0 <= m) st = z;
    const leg = legs.find((l) => l.name === st.name);
    vmax[m] = (st.limit * leg.factor / 3.6) * (1 + 0.035 * Math.sin(m / 85));
  }
  for (const c of caps) for (let m = Math.floor(c.s0); m <= Math.ceil(c.s1) && m <= L; m++) vmax[m] = Math.min(vmax[m], c.v);
  vmax[L] = 0;
  const DEC = 2.2, ACC = 1.8;
  for (let m = L - 1; m >= 0; m--) vmax[m] = Math.min(vmax[m], Math.sqrt(vmax[m + 1] ** 2 + 2 * DEC));
  const vel = new Float64Array(L + 1);
  for (let m = 1; m <= L; m++) vel[m] = Math.min(vmax[m], Math.sqrt(vel[m - 1] ** 2 + 2 * ACC));
  const vAt = (d) => {
    const m = clamp(Math.floor(d), 0, L - 1), f = d - m;
    return vel[m] * (1 - f) + vel[m + 1] * f;
  };

  // Integrate the profile over time to get GPS-like samples every 0.5 s.
  const samples = [{ t: 0, s: 0, v: 0 }];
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

  return {
    name: 'Sample drive',
    destination: 'Lakeview Park',
    ref: { lat: 45.5231, lon: -122.6765 },
    startTime: new Date(2026, 5, 14, 17, 42, 0),
    path, length, samples, steps, streets,
    duration: samples[samples.length - 1].t,
  };
}

function trackToGpx(tr) {
  const pts = [];
  let last = -1;
  for (const smp of tr.samples) {
    if (smp.t - last < 1 && smp !== tr.samples[tr.samples.length - 1]) continue;
    last = smp.t;
    const p = pointAt(tr, smp.s);
    const ll = xyToLL(p.x, p.y, tr.ref);
    const time = new Date(tr.startTime.getTime() + smp.t * 1000).toISOString();
    pts.push(`      <trkpt lat="${ll.lat.toFixed(7)}" lon="${ll.lon.toFixed(7)}"><time>${time}</time><speed>${smp.v.toFixed(2)}</speed></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Dash Cam HUD" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${tr.name}</name>
    <trkseg>
${pts.join('\n')}
    </trkseg>
  </trk>
</gpx>
`;
}

/* ------------------------------------------------------------------ */
/* GPX import                                                          */
/* ------------------------------------------------------------------ */

function chaikin(pts, iterations) {
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    const next = [out[0]];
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

function withDistances(pts) {
  let s = 0;
  return pts.map((p, i) => {
    if (i > 0) s += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
    return { x: p.x, y: p.y, s };
  });
}

// Find turns in a recorded track from changes in direction.
function detectTurns(tr) {
  const found = [];
  const span = 30;
  for (let s = span; s < tr.length - span; s += 4) {
    const p0 = pointAt(tr, s - span), p1 = pointAt(tr, s), p2 = pointAt(tr, s + span);
    const b1 = Math.atan2(p1.x - p0.x, p1.y - p0.y);
    const b2 = Math.atan2(p2.x - p1.x, p2.y - p1.y);
    const dh = angDiff(b2, b1);
    if (Math.abs(dh) > 22 * D2R) found.push({ s, dh });
  }
  // Keep the strongest point in each cluster.
  const steps = [];
  for (const f of found) {
    const last = steps[steps.length - 1];
    if (last && f.s - last.s < 70) {
      if (Math.abs(f.dh) > Math.abs(last.dh)) Object.assign(last, f);
    } else {
      steps.push({ ...f });
    }
  }
  // Classify by the total change in direction across the whole turn.
  return steps
    .map((st) => ({ s: st.s, type: classifyTurn(angDiff(headingAt(tr, st.s + 45), headingAt(tr, st.s - 45))), street: null }))
    .filter((st) => st.type !== 'straight');
}

function parseGpx(text, name) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Not a valid GPX/XML file');
  let nodes = [...doc.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('rtept')];
  if (nodes.length < 2) throw new Error('No track points found in the GPX file');

  const raw = nodes.map((n) => {
    const timeEl = n.getElementsByTagName('time')[0];
    const speedEl = n.getElementsByTagNameNS('*', 'speed')[0];
    return {
      lat: parseFloat(n.getAttribute('lat')),
      lon: parseFloat(n.getAttribute('lon')),
      time: timeEl ? Date.parse(timeEl.textContent) : NaN,
      speed: speedEl ? parseFloat(speedEl.textContent) : NaN,
    };
  }).filter((p) => isFinite(p.lat) && isFinite(p.lon));

  const ref = { lat: raw[0].lat, lon: raw[0].lon };
  const hasTime = raw.every((p) => isFinite(p.time));

  // Drop points that did not move (GPS jitter while stopped) but keep their timing.
  const pts = [];
  for (const p of raw) {
    const xy = llToXY(p.lat, p.lon, ref);
    const last = pts[pts.length - 1];
    if (last && Math.hypot(xy.x - last.x, xy.y - last.y) < 0.5) { last.times.push(p); continue; }
    pts.push({ x: xy.x, y: xy.y, times: [p] });
  }
  if (pts.length < 2) throw new Error('The track does not move');

  const orig = withDistances(pts);
  const origLen = orig[orig.length - 1].s;
  const path = withDistances(chaikin(pts, 2));
  const length = path[path.length - 1].s;
  const scale = length / origLen;

  const t0 = hasTime ? raw[0].time : 0;
  const samples = [];
  pts.forEach((p, i) => {
    for (const r of p.times) {
      samples.push({ t: hasTime ? (r.time - t0) / 1000 : orig[i].s / 12, s: orig[i].s * scale, v: r.speed });
    }
  });
  samples.sort((a, b) => a.t - b.t);
  // Fill in speeds the file did not provide from distance over time.
  samples.forEach((smp, i) => {
    if (isFinite(smp.v)) return;
    const a = samples[Math.max(0, i - 2)], b = samples[Math.min(samples.length - 1, i + 2)];
    smp.v = b.t > a.t ? (b.s - a.s) / (b.t - a.t) : 0;
  });

  const tr = {
    name, destination: null, ref,
    startTime: new Date(hasTime ? t0 : Date.now()),
    path, length, samples, streets: null,
    duration: samples[samples.length - 1].t - samples[0].t,
  };
  tr.steps = [...detectTurns(tr), { s: length, type: 'arrive', street: null }];
  return tr;
}

/* ------------------------------------------------------------------ */
/* Camera projection                                                   */
/* ------------------------------------------------------------------ */

function camera() {
  return { f: W * 0.55, hor: H * state.horizon };
}

// World point -> camera frame (x right, z forward), relative to the car.
function toCam(p, car) {
  const dx = p.x - car.x, dy = p.y - car.y;
  const sn = Math.sin(car.h), cs = Math.cos(car.h);
  return { x: dx * cs - dy * sn - LANE, z: dx * sn + dy * cs };
}

function project(c, cam) {
  return [W / 2 + cam.f * c.x / c.z, cam.hor + cam.f * CAM_H / c.z];
}

function lateral(pose, u) {
  return { x: pose.x + Math.cos(pose.h) * u, y: pose.y - Math.sin(pose.h) * u };
}

function clipSeg(a, b) {
  if (a.z < NEAR && b.z < NEAR) return null;
  if (a.z < NEAR) { const k = (NEAR - a.z) / (b.z - a.z); a = { x: a.x + (b.x - a.x) * k, z: NEAR }; }
  if (b.z < NEAR) { const k = (NEAR - b.z) / (a.z - b.z); b = { x: b.x + (a.x - b.x) * k, z: NEAR }; }
  return [a, b];
}

// Ground quads for a band [u0, u1] metres across a centre line.
function bandQuads(poses, u0, u1, car, keep) {
  const quads = [];
  for (let i = 0; i < poses.length - 1; i++) {
    if (keep && !keep(poses[i])) continue;
    const a = poses[i], b = poses[i + 1];
    const e0 = clipSeg(toCam(lateral(a, u0), car), toCam(lateral(b, u0), car));
    const e1 = clipSeg(toCam(lateral(a, u1), car), toCam(lateral(b, u1), car));
    if (!e0 || !e1) continue;
    quads.push({ z: (e0[0].z + e0[1].z + e1[0].z + e1[1].z) / 4, pts: [e0[0], e0[1], e1[1], e1[0]] });
  }
  return quads;
}

function fillQuads(quads, cam, colorFn) {
  quads.sort((a, b) => b.z - a.z);
  ctx.lineWidth = 1;
  ctx.lineJoin = 'round';
  for (const q of quads) {
    const col = colorFn(q.z);
    ctx.fillStyle = col;
    ctx.strokeStyle = col; // hides anti-aliasing seams between neighbouring quads
    ctx.beginPath();
    q.pts.forEach((c, i) => {
      const [sx, sy] = project(c, cam);
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/* ------------------------------------------------------------------ */
/* Synthetic road scene (stands in for video in sample mode)           */
/* ------------------------------------------------------------------ */

const HAZE = [196, 214, 226];

function drawScene(tr, st) {
  const cam = camera();
  const car = { x: st.x, y: st.y, h: st.h };

  // Sky
  const sky = ctx.createLinearGradient(0, 0, 0, cam.hor);
  sky.addColorStop(0, '#5d93c9');
  sky.addColorStop(1, '#c9dbe6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, cam.hor + 1);

  // Hills that pan with heading (panorama wraps every 2*pi*f pixels)
  const layers = [
    { amp: 34, base: 26, col: '#9fb3b4', k: [3, 7, 11], ph: 0.0 },
    { amp: 22, base: 10, col: '#7f9a86', k: [5, 9, 13], ph: 1.7 },
  ];
  for (const L of layers) {
    ctx.fillStyle = L.col;
    ctx.beginPath();
    ctx.moveTo(0, cam.hor + 1);
    for (let px = 0; px <= W; px += 8) {
      const u = (px - W / 2) / cam.f + st.h + L.ph;
      const n = Math.sin(L.k[0] * u) * 0.5 + Math.sin(L.k[1] * u) * 0.3 + Math.sin(L.k[2] * u) * 0.2;
      ctx.lineTo(px, cam.hor - L.base - L.amp * (0.5 + 0.5 * n));
    }
    ctx.lineTo(W, cam.hor + 1);
    ctx.fill();
  }

  // Ground
  const ground = ctx.createLinearGradient(0, cam.hor, 0, H);
  ground.addColorStop(0, '#a9b9a2');
  ground.addColorStop(0.08, '#7d9663');
  ground.addColorStop(1, '#4f6b38');
  ctx.fillStyle = ground;
  ctx.fillRect(0, cam.hor, W, H - cam.hor);

  // Road centre line ahead of the car
  const poses = [];
  for (let s = st.s - 8; s <= st.s + 320; s += (s - st.s < 40 ? 2 : 4)) poses.push(poseAtExt(tr, s));

  // Side streets at nearby maneuvers so the turns have somewhere to go
  const crosses = [];
  for (const step of tr.steps) {
    if (step.type === 'arrive' || Math.abs(step.s - st.s) > 320) continue;
    const P = pointAt(tr, step.s);
    const hin = headingAt(tr, step.s - 25), hout = headingAt(tr, step.s + 25);
    const line = (h, from, to) => {
      const out = [];
      for (let d = from; d <= to; d += 6) out.push({ x: P.x + Math.sin(h) * d, y: P.y + Math.cos(h) * d, h });
      return out;
    };
    crosses.push(line(hout, -160, 160));
    crosses.push(line(hin, 0, 160));
  }

  const roadColor = (z) => mix([58, 62, 68], HAZE, z / 420);
  let surface = bandQuads(poses, -ROAD_HALF, ROAD_HALF, car);
  for (const c of crosses) surface = surface.concat(bandQuads(c, -ROAD_HALF, ROAD_HALF, car));
  fillQuads(surface, cam, roadColor);

  // Markings: solid edges, dashed centre line
  const lineColor = (z) => mix([236, 236, 230], HAZE, z / 300);
  // Edge lines stop at intersections so the side streets stay open.
  const turns = tr.steps.filter((stp) => stp.type !== 'arrive' && !stp.type.startsWith('slight'));
  const notAtJunction = (p) => !turns.some((stp) => Math.abs(stp.s - p.s) < 16);
  const marks = [
    ...bandQuads(poses, ROAD_HALF - 0.35, ROAD_HALF - 0.2, car, notAtJunction),
    ...bandQuads(poses, -ROAD_HALF + 0.2, -ROAD_HALF + 0.35, car, notAtJunction),
    ...bandQuads(poses, -0.08, 0.08, car, (p) => ((p.s % 12) + 12) % 12 < 5),
  ];
  fillQuads(marks, cam, lineColor);

  // Trees along the roadside
  const sprites = [];
  const SPACING = 26;
  for (let k = Math.floor((st.s - 10) / SPACING); k <= (st.s + 300) / SPACING; k++) {
    const sk = k * SPACING;
    if (tr.steps.some((stp) => stp.type !== 'arrive' && Math.abs(stp.s - sk) < 22)) continue;
    for (const side of [-1, 1]) {
      const r = hash(k * 2 + (side > 0 ? 1 : 0));
      if (r < 0.25) continue;
      const pose = poseAtExt(tr, sk + r * 10);
      const c = toCam(lateral(pose, side * (ROAD_HALF + 4 + r * 9)), car);
      if (c.z < NEAR + 1) continue;
      sprites.push({ c, r });
    }
  }
  sprites.sort((a, b) => b.c.z - a.c.z);
  for (const { c, r } of sprites) {
    const [sx, sy] = project(c, cam);
    const m = cam.f / c.z; // pixels per metre at this depth
    const fog = c.z / 340;
    const trunkH = (2 + r * 1.5) * m, canopy = (1.8 + r * 1.6) * m;
    ctx.fillStyle = mix([92, 70, 52], HAZE, fog);
    ctx.fillRect(sx - 0.15 * m, sy - trunkH, 0.3 * m, trunkH);
    ctx.fillStyle = mix(r > 0.6 ? [58, 104, 52] : [74, 122, 60], HAZE, fog);
    ctx.beginPath();
    ctx.ellipse(sx, sy - trunkH - canopy * 0.7, canopy, canopy * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dash cam look: car hood and vignette
  ctx.fillStyle = '#121417';
  ctx.beginPath();
  ctx.moveTo(0, H);
  ctx.lineTo(0, H - 18);
  ctx.quadraticCurveTo(W / 2, H - 70, W, H - 18);
  ctx.lineTo(W, H);
  ctx.fill();
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}

function drawVideoFrame() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (video.readyState < 2 || !video.videoWidth) return;
  const vw = video.videoWidth, vh = video.videoHeight;
  const k = Math.max(W / vw, H / vh); // cover
  const dw = vw * k, dh = vh * k;
  ctx.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh);
}

/* ------------------------------------------------------------------ */
/* Directions painted on the road                                      */
/* ------------------------------------------------------------------ */

const CHEVRON = [[-1, 0.1], [0, 1.1], [1, 0.1], [1, -0.5], [0, 0.5], [-1, -0.5]];

function drawRoadArrows(tr, st, time) {
  const show = 260;
  if (st.arrived || st.distToNext > show) return;
  const cam = camera();
  const car = { x: st.x, y: st.y, h: st.h };
  const end = st.next.type === 'arrive' ? tr.length : st.next.s + 32;
  const SPACING = 7;
  const marks = [];
  for (let s = Math.ceil((st.s + 5) / SPACING) * SPACING; s <= Math.min(end, st.s + show); s += SPACING) {
    const pose = poseAtExt(tr, s);
    const c = lateral(pose, LANE);
    const fx = Math.sin(pose.h), fy = Math.cos(pose.h), rx = Math.cos(pose.h), ry = -Math.sin(pose.h);
    const pts = CHEVRON.map(([u, v]) => toCam({ x: c.x + rx * u * 0.85 + fx * v * 1.7, y: c.y + ry * u * 0.85 + fy * v * 1.7 }, car));
    if (pts.some((p) => p.z < NEAR + 0.5)) continue;
    marks.push({ s, pts, z: pts[1].z });
  }
  marks.sort((a, b) => b.z - a.z);

  // Fade in as the turn approaches, fade out with depth.
  const approach = clamp((show - st.distToNext) / 60, 0, 1);
  ctx.save();
  ctx.shadowColor = 'rgba(53, 214, 255, 0.9)';
  ctx.shadowBlur = 14;
  for (const m of marks) {
    const pulse = 0.65 + 0.35 * Math.sin(m.s * 0.35 - time * 7);
    const a = approach * clamp(1.15 - m.z / 200, 0.15, 1) * pulse;
    ctx.fillStyle = `rgba(53, 214, 255, ${a.toFixed(3)})`;
    ctx.beginPath();
    m.pts.forEach((c, i) => {
      const [sx, sy] = project(c, cam);
      if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy);
    });
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Destination marker standing on the road
  if (st.next.type === 'arrive') {
    const pose = poseAtExt(tr, tr.length);
    const c = toCam(lateral(pose, LANE), car);
    if (c.z > NEAR + 1) {
      const [sx, sy] = project(c, cam);
      const m = cam.f / c.z;
      const hgt = 3.2 * m;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 8;
      ctx.fillStyle = '#ff5a5f';
      ctx.fillRect(sx - 0.06 * m, sy - hgt, 0.12 * m, hgt);
      ctx.beginPath();
      ctx.arc(sx, sy - hgt, 0.75 * m, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(sx, sy - hgt, 0.3 * m, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(x, y, w, h) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = 'rgba(12, 16, 22, 0.72)';
  rr(x, y, w, h, 14);
  ctx.fill();
  ctx.restore();
}

function text(str, x, y, size, opts = {}) {
  ctx.font = `${opts.weight || 400} ${size}px ${opts.mono ? MONO : FONT}`;
  ctx.fillStyle = opts.color || '#fff';
  ctx.textAlign = opts.align || 'left';
  ctx.textBaseline = opts.baseline || 'alphabetic';
  if (opts.maxWidth) {
    let s = str;
    while (s.length > 3 && ctx.measureText(s).width > opts.maxWidth) s = s.slice(0, -2);
    if (s !== str) str = s.replace(/\s+$/, '') + '…';
  }
  ctx.fillText(str, x, y);
}

function fmtDist(m) {
  if (state.units === 'metric') {
    if (m < 995) return `${Math.max(0, Math.round(m / 10) * 10)} m`;
    return `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`;
  }
  const ft = m * 3.28084;
  if (ft < 950) return `${Math.max(0, Math.round(ft / 50) * 50)} ft`;
  return `${(m / 1609.344).toFixed(1)} mi`;
}
const speedValue = (v) => Math.round(state.units === 'metric' ? v * 3.6 : v * 2.23694);
const speedUnit = () => (state.units === 'metric' ? 'km/h' : 'mph');
const limitValue = (kmh) => (state.units === 'metric' ? kmh : Math.round(kmh / 1.609344 / 5) * 5);
function fmtDur(sec) {
  const m = Math.round(sec / 60);
  if (sec < 45) return '<1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}
const fmtClock = (d, sec = true) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });

function drawTurnIcon(type, cx, cy, size, color, holeColor = '#13866b') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'arrive') {
    ctx.beginPath();
    ctx.arc(0, -12, 26, Math.PI * 0.85, Math.PI * 0.15);
    ctx.lineTo(0, 40);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = holeColor;
    ctx.beginPath();
    ctx.arc(0, -12, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const side = type.includes('left') ? -1 : 1;
  const kind = type.replace(/-(left|right)$/, '').replace(/^(left|right)$/, 'turn');
  let end, dir;
  ctx.beginPath();
  if (kind === 'straight') {
    ctx.moveTo(0, 44); ctx.lineTo(0, -22);
    end = [0, -22]; dir = [0, -1];
  } else if (kind === 'slight') {
    ctx.moveTo(-10 * side, 44); ctx.lineTo(-10 * side, 10); ctx.lineTo(14 * side, -20);
    end = [14 * side, -20]; dir = [0.62 * side, -0.78];
  } else if (kind === 'sharp') {
    ctx.moveTo(-16 * side, 44); ctx.lineTo(-16 * side, -14);
    ctx.quadraticCurveTo(-16 * side, -36, 4 * side, -22); ctx.lineTo(14 * side, 0);
    end = [14 * side, 0]; dir = [0.45 * side, 0.89];
  } else {
    ctx.moveTo(-14 * side, 44); ctx.lineTo(-14 * side, 0);
    ctx.quadraticCurveTo(-14 * side, -22, 10 * side, -22);
    end = [10 * side, -22]; dir = [side, 0];
  }
  ctx.stroke();
  const n = [-dir[1], dir[0]];
  ctx.beginPath();
  ctx.moveTo(end[0] + dir[0] * 24, end[1] + dir[1] * 24);
  ctx.lineTo(end[0] + n[0] * 20, end[1] + n[1] * 20);
  ctx.lineTo(end[0] - n[0] * 20, end[1] - n[1] * 20);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawBanner(tr, st) {
  const w = 600, h = 108, x = (W - w) / 2, y = 22;
  panel(x, y, w, h);
  ctx.save();
  rr(x, y, w, h, 14);
  ctx.clip();
  ctx.fillStyle = st.arrived ? '#2c7a4b' : '#13866b';
  ctx.fillRect(x, y, h, h);
  ctx.restore();

  const step = st.arrived ? { type: 'arrive' } : st.next;
  drawTurnIcon(step.type, x + h / 2, y + h / 2, 76, '#fff', st.arrived ? '#2c7a4b' : '#13866b');

  const tx = x + h + 22;
  if (st.arrived) {
    text('You have arrived', tx, y + 50, 34, { weight: 700 });
    text(tr.destination || 'Destination', tx, y + 84, 20, { color: '#c9d1d9', maxWidth: w - h - 40 });
    return;
  }
  const d = st.distToNext;
  text(d < 30 ? 'Now' : fmtDist(d), tx, y + 50, 38, { weight: 700 });
  text(instructionFor(step, tr), tx, y + 84, 22, { color: '#dbe4ec', maxWidth: w - h - 120 });

  // Small preview of the maneuver after this one when they are close together.
  if (st.after && st.after.s - step.s < 250) {
    const bx = x + w - 84, by = y + 22;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rr(bx, by, 64, 64, 10);
    ctx.fill();
    text('then', bx + 32, by + 16, 12, { color: '#9fb0bf', align: 'center' });
    drawTurnIcon(st.after.type, bx + 32, by + 40, 34, '#dbe4ec', '#2a3138');
  }
}

function drawSpeed(st) {
  const cx = 128, cy = H - 120, r = 88;
  panel(cx - r - 18, cy - r - 18, 2 * r + 36 + (st.limit ? 98 : 0), 2 * r + 36);

  const vDisp = speedValue(st.v);
  const vmaxDisp = state.units === 'metric' ? 160 : 100;
  const over = st.limit != null && st.v * 3.6 > st.limit + 3;
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  ctx.lineCap = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 8, a0, a1);
  ctx.stroke();
  ctx.strokeStyle = over ? '#ff4d4d' : '#35d6ff';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 8, a0, a0 + (a1 - a0) * clamp(vDisp / vmaxDisp, 0, 1));
  ctx.stroke();
  // Limit tick on the dial
  if (st.limit != null) {
    const la = a0 + (a1 - a0) * clamp(limitValue(st.limit) / vmaxDisp, 0, 1);
    ctx.strokeStyle = '#ff4d4d';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(la) * (r - 20), cy + Math.sin(la) * (r - 20));
    ctx.lineTo(cx + Math.cos(la) * (r + 2), cy + Math.sin(la) * (r + 2));
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  text(String(vDisp), cx, cy + 14, 58, { weight: 700, align: 'center', color: over ? '#ff6b6b' : '#fff' });
  text(speedUnit(), cx, cy + 44, 16, { align: 'center', color: '#9fb0bf' });

  if (st.limit != null) {
    const sx = cx + r + 58, sy = cy + 4, sr = 38;
    const flash = over && Math.floor(performance.now() / 400) % 2 === 0;
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = flash ? '#ff9a9a' : '#d7262c';
    ctx.beginPath();
    ctx.arc(sx, sy, sr - 4, 0, Math.PI * 2);
    ctx.stroke();
    text(String(limitValue(st.limit)), sx, sy + 11, 30, { weight: 800, align: 'center', color: '#111' });
  }
}

function drawInfo(tr, st) {
  const x = 22, y = 22, w = 300, h = 108;
  panel(x, y, w, h);
  text(st.street || 'Unknown road', x + 18, y + 38, 24, { weight: 700, maxWidth: w - 36 });
  const lat = `${Math.abs(st.lat).toFixed(5)}° ${st.lat >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(st.lon).toFixed(5)}° ${st.lon >= 0 ? 'E' : 'W'}`;
  text(`${lat}  ${lon}`, x + 18, y + 66, 14, { mono: true, color: '#b8c4cf' });
  const date = st.clock.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  text(`${date}  ${fmtClock(st.clock)}`, x + 18, y + 90, 14, { mono: true, color: '#b8c4cf' });
}

function drawTrip(tr, st) {
  const w = 260, h = 108, x = W - 22 - w, y = 22;
  panel(x, y, w, h);
  text(tr.destination ? `To ${tr.destination}` : 'To end of track', x + 18, y + 32, 15, { color: '#9fb0bf', maxWidth: w - 36 });
  text(`${fmtDur(st.remainingTime)} · ${fmtDist(st.remaining)}`, x + 18, y + 64, 26, { weight: 700, maxWidth: w - 36 });
  const eta = new Date(st.clock.getTime() + st.remainingTime * 1000);
  text(`Arrive ${fmtClock(eta, false)}`, x + 18, y + 90, 15, { color: '#b8c4cf' });
}

function drawMinimap(tr, st) {
  const size = 250, x0 = W - 22 - size, y0 = H - 22 - size;
  const k = 0.7; // pixels per metre
  panel(x0, y0, size, size);
  ctx.save();
  rr(x0, y0, size, size, 14);
  ctx.clip();
  ctx.fillStyle = '#16202b';
  ctx.fillRect(x0, y0, size, size);

  const cx = x0 + size / 2, cy = y0 + size * 0.64;
  ctx.translate(cx, cy);
  ctx.rotate(-st.h);
  const P = (p) => [(p.x - st.x) * k, -(p.y - st.y) * k];

  // Faint grid aligned to north, like a city block map
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  const G = 80, ext = 420;
  for (let gx = Math.floor((st.x - ext) / G) * G; gx < st.x + ext; gx += G) {
    ctx.beginPath(); ctx.moveTo((gx - st.x) * k, -ext * k); ctx.lineTo((gx - st.x) * k, ext * k); ctx.stroke();
  }
  for (let gy = Math.floor((st.y - ext) / G) * G; gy < st.y + ext; gy += G) {
    ctx.beginPath(); ctx.moveTo(-ext * k, -(gy - st.y) * k); ctx.lineTo(ext * k, -(gy - st.y) * k); ctx.stroke();
  }

  // Route: travelled part grey, remaining part bright
  const stride = Math.max(1, Math.floor(tr.path.length / 1500));
  const drawPath = (fromS, toS, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let first = true;
    for (let i = 0; i < tr.path.length; i += stride) {
      const p = tr.path[i];
      if (p.s < fromS || p.s > toS) continue;
      const [px, py] = P(p);
      if (first) { ctx.moveTo(px, py); first = false; } else ctx.lineTo(px, py);
    }
    const [ex, ey] = P(pointAt(tr, clamp(toS, 0, tr.length)));
    ctx.lineTo(ex, ey);
    ctx.stroke();
  };
  drawPath(0, st.s, 'rgba(160,170,180,0.55)', 5);
  drawPath(st.s, tr.length, 'rgba(10,60,90,0.9)', 11);
  drawPath(st.s, tr.length, '#35d6ff', 6);

  // Next maneuver dot and destination pin
  if (!st.arrived && st.next.type !== 'arrive') {
    const [nx, ny] = P(pointAt(tr, st.next.s));
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(nx, ny, 5, 0, Math.PI * 2); ctx.fill();
  }
  const [dx, dy] = P(pointAt(tr, tr.length));
  ctx.save();
  ctx.translate(dx, dy);
  ctx.rotate(st.h);
  ctx.fillStyle = '#ff5a5f';
  ctx.beginPath();
  ctx.arc(0, -16, 9, Math.PI * 0.85, Math.PI * 0.15);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.restore();

  // North indicator
  const nAng = -st.h;
  const nx = x0 + 22, ny = y0 + 24;
  ctx.save();
  ctx.translate(nx, ny);
  ctx.rotate(nAng);
  ctx.fillStyle = '#ff5a5f';
  ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(6, 2); ctx.lineTo(-6, 2); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#c9d1d9';
  ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(6, 2); ctx.lineTo(-6, 2); ctx.closePath(); ctx.fill();
  ctx.restore();
  text('N', nx, ny + 28, 11, { align: 'center', color: '#9fb0bf', weight: 700 });

  // Car marker (always points up: the map is heading-up)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(10, 10); ctx.lineTo(0, 4); ctx.lineTo(-10, 10); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Playback                                                            */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);
const ui = {
  play: $('play'), seek: $('seek'), time: $('time'), rate: $('rate'),
  status: $('status'), record: $('record'), offset: $('offset'),
};

function duration() {
  if (state.mode === 'video') return isFinite(video.duration) ? video.duration : 0;
  return state.track.duration;
}
function currentTime() {
  return state.mode === 'video' ? video.currentTime : state.t;
}
function trackTime() {
  return currentTime() + (state.mode === 'video' ? state.offset : 0) + state.track.samples[0].t;
}

function setPlaying(on) {
  if (state.mode === 'video') {
    if (on) video.play().catch(() => {}); else video.pause();
  } else {
    if (on && state.t >= duration()) state.t = 0;
    state.playing = on;
  }
}
function isPlaying() {
  return state.mode === 'video' ? !video.paused && !video.ended : state.playing;
}
function seek(t) {
  t = clamp(t, 0, duration());
  if (state.mode === 'video') video.currentTime = t; else state.t = t;
}

function render() {
  const tr = state.track;
  const st = stateAt(tr, trackTime());
  if (state.mode === 'video') drawVideoFrame(); else drawScene(tr, st);
  const L = state.layers;
  if (L.arrows) drawRoadArrows(tr, st, performance.now() / 1000);
  if (L.banner) drawBanner(tr, st);
  if (L.info) drawInfo(tr, st);
  if (L.trip) drawTrip(tr, st);
  if (L.speed) drawSpeed(st);
  if (L.minimap) drawMinimap(tr, st);
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let lastFrame = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (state.mode === 'sample' && state.playing) {
    state.t += dt * state.rate;
    if (state.t >= duration()) { state.t = duration(); state.playing = false; stopRecording(); }
  }
  render();
  const d = duration();
  ui.play.textContent = isPlaying() ? 'Pause' : 'Play';
  if (document.activeElement !== ui.seek) ui.seek.value = d ? (currentTime() / d) * 1000 : 0;
  ui.time.textContent = `${fmtTime(currentTime())} / ${fmtTime(d)}`;
  requestAnimationFrame(loop);
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

function startRecording() {
  if (!window.MediaRecorder || !canvas.captureStream) {
    ui.status.textContent = 'This browser cannot record the canvas. Try Chrome, Edge or Firefox.';
    return;
  }
  const stream = canvas.captureStream(30);
  if (state.mode === 'video' && video.captureStream) {
    try { video.captureStream().getAudioTracks().forEach((t) => stream.addTrack(t)); } catch (e) { /* no audio */ }
  }
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 8e6 } : undefined);
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    const blob = new Blob(chunks, { type: 'video/webm' });
    download(blob, 'dashcam-hud.webm');
    ui.status.textContent = `Saved dashcam-hud.webm (${(blob.size / 1e6).toFixed(1)} MB).`;
    ui.record.textContent = 'Record WebM';
    ui.record.classList.remove('recording');
    state.recorder = null;
  };
  state.rate = 1;
  ui.rate.value = '1';
  video.playbackRate = 1;
  if (currentTime() >= duration() - 0.1) seek(0);
  rec.start(500);
  state.recorder = rec;
  setPlaying(true);
  ui.record.textContent = 'Stop';
  ui.record.classList.add('recording');
  ui.status.textContent = 'Recording… plays in real time.';
}

function stopRecording() {
  if (state.recorder && state.recorder.state !== 'inactive') {
    setPlaying(false);
    state.recorder.stop();
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ------------------------------------------------------------------ */
/* UI wiring                                                           */
/* ------------------------------------------------------------------ */

function useSample() {
  if (state.mode === 'video') video.pause();
  state.mode = 'sample';
  state.track = state.sampleTrack;
  state.t = 0;
  state.playing = false;
  ui.status.textContent = 'Sample drive: a generated 3.2 km route with five maneuvers. Press Play.';
}

ui.play.addEventListener('click', () => setPlaying(!isPlaying()));
ui.seek.addEventListener('input', () => seek((ui.seek.value / 1000) * duration()));
ui.rate.addEventListener('change', () => {
  state.rate = parseFloat(ui.rate.value);
  video.playbackRate = state.rate;
});
ui.offset.addEventListener('input', () => { state.offset = parseFloat(ui.offset.value) || 0; });
$('units').addEventListener('change', (e) => { state.units = e.target.value; });
$('horizon').addEventListener('input', (e) => { state.horizon = parseFloat(e.target.value); });
document.querySelectorAll('[data-layer]').forEach((el) => {
  el.addEventListener('change', () => { state.layers[el.dataset.layer] = el.checked; });
});
$('useSample').addEventListener('click', useSample);
$('downloadGpx').addEventListener('click', () => {
  download(new Blob([trackToGpx(state.sampleTrack)], { type: 'application/gpx+xml' }), 'sample-drive.gpx');
});
ui.record.addEventListener('click', () => (state.recorder ? stopRecording() : startRecording()));

$('videoFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file);
  video.playbackRate = state.rate;
  state.mode = 'video';
  state.playing = false;
  ui.status.textContent = state.track === state.sampleTrack
    ? `Loaded ${file.name}. The overlay uses the sample GPS track until you load a GPX file.`
    : `Loaded ${file.name} with GPS track "${state.track.name}".`;
  e.target.value = '';
});
video.addEventListener('ended', stopRecording);

$('gpxFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const tr = parseGpx(await file.text(), file.name.replace(/\.gpx$/i, ''));
    state.track = tr;
    state.t = 0;
    const turns = tr.steps.length - 1;
    ui.status.textContent = `Loaded ${file.name}: ${fmtDist(tr.length)}, ${fmtTime(tr.duration)} long, ${turns} turn${turns === 1 ? '' : 's'} found.`
      + (state.mode === 'video' ? ' Use GPS offset to line it up with the video.' : '');
  } catch (err) {
    ui.status.textContent = `Could not read ${file.name}: ${err.message}`;
  }
  e.target.value = '';
});

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) {
    e.preventDefault();
    setPlaying(!isPlaying());
  }
});

state.sampleTrack = buildSampleTrack();
useSample();
requestAnimationFrame(loop);

// Exposed for testing in the browser console.
window.dashcamHud = { state, stateAt, parseGpx, trackToGpx, seek, setPlaying };
