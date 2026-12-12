// Draws the synthetic road scene and the navigation overlay onto a 1280x720
// canvas. Ported from the dashcam-hud prototype.

import { clamp, hash } from '../geo';
import {
  Pose, StepType, Track, TrackState, headingAt, instructionFor, pointAt, poseAtExt,
} from './track';

export const HUD_W = 1280;
export const HUD_H = 720;
const W = HUD_W, H = HUD_H;
const LANE = 1.75;      // camera is this far right of the road centre (right-hand traffic)
const ROAD_HALF = 3.6;
const NEAR = 1.2;
const CAM_H = 1.35;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const HAZE: RGB = [196, 214, 226];

type RGB = [number, number, number];
type Cam = { x: number; z: number };
type Quad = { z: number; pts: Cam[] };

export type Units = 'metric' | 'imperial';
export type Layers = { arrows: boolean; banner: boolean; speed: boolean; info: boolean; trip: boolean; minimap: boolean };
export const ALL_LAYERS: Layers = { arrows: true, banner: true, speed: true, info: true, trip: true, minimap: true };

export type HudOptions = {
  units: Units;
  horizon: number;   // 0..1, fraction of the frame height
  layers: Layers;
};

function mix(c1: RGB, c2: RGB, k: number) {
  k = clamp(k, 0, 1);
  return `rgb(${Math.round(c1[0] + (c2[0] - c1[0]) * k)},${Math.round(c1[1] + (c2[1] - c1[1]) * k)},${Math.round(c1[2] + (c2[2] - c1[2]) * k)})`;
}

function lateral(p: Pose | { x: number; y: number; h: number }, u: number) {
  return { x: p.x + Math.cos(p.h) * u, y: p.y - Math.sin(p.h) * u };
}

function clipSeg(a: Cam, b: Cam): [Cam, Cam] | null {
  if (a.z < NEAR && b.z < NEAR) return null;
  if (a.z < NEAR) { const k = (NEAR - a.z) / (b.z - a.z); a = { x: a.x + (b.x - a.x) * k, z: NEAR }; }
  if (b.z < NEAR) { const k = (NEAR - b.z) / (a.z - b.z); b = { x: b.x + (a.x - b.x) * k, z: NEAR }; }
  return [a, b];
}

export function fmtDist(m: number, units: Units): string {
  if (units === 'metric') {
    if (m < 995) return `${Math.max(0, Math.round(m / 10) * 10)} m`;
    return `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`;
  }
  const ft = m * 3.28084;
  if (ft < 950) return `${Math.max(0, Math.round(ft / 50) * 50)} ft`;
  return `${(m / 1609.344).toFixed(1)} mi`;
}

export function fmtDur(sec: number): string {
  const m = Math.round(sec / 60);
  if (sec < 45) return '<1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

const fmtClock = (d: Date, sec = true) =>
  d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });

const CHEVRON = [[-1, 0.1], [0, 1.1], [1, 0.1], [1, -0.5], [0, 0.5], [-1, -0.5]];

export class HudRenderer {
  constructor(private ctx: CanvasRenderingContext2D, public opt: HudOptions) {}

  /** Draw one frame. If `video` is given it is used as the background. */
  draw(tr: Track, st: TrackState, video?: HTMLVideoElement | null) {
    if (video) this.drawVideo(video); else this.drawScene(tr, st);
    const L = this.opt.layers;
    if (L.arrows) this.drawRoadArrows(tr, st, performance.now() / 1000);
    if (L.banner) this.drawBanner(tr, st);
    if (L.info) this.drawInfo(st);
    if (L.trip) this.drawTrip(tr, st);
    if (L.speed) this.drawSpeed(st);
    if (L.minimap) this.drawMinimap(tr, st);
  }

  /* ---------------- camera ---------------- */

  private cam() {
    return { f: W * 0.55, hor: H * this.opt.horizon };
  }

  private toCam(p: { x: number; y: number }, car: { x: number; y: number; h: number }): Cam {
    const dx = p.x - car.x, dy = p.y - car.y;
    const sn = Math.sin(car.h), cs = Math.cos(car.h);
    return { x: dx * cs - dy * sn - LANE, z: dx * sn + dy * cs };
  }

  private project(c: Cam): [number, number] {
    const cam = this.cam();
    return [W / 2 + (cam.f * c.x) / c.z, cam.hor + (cam.f * CAM_H) / c.z];
  }

  private bandQuads(poses: Pose[], u0: number, u1: number, car: Pose, keep?: (p: Pose) => boolean): Quad[] {
    const quads: Quad[] = [];
    for (let i = 0; i < poses.length - 1; i++) {
      if (keep && !keep(poses[i])) continue;
      const a = poses[i], b = poses[i + 1];
      const e0 = clipSeg(this.toCam(lateral(a, u0), car), this.toCam(lateral(b, u0), car));
      const e1 = clipSeg(this.toCam(lateral(a, u1), car), this.toCam(lateral(b, u1), car));
      if (!e0 || !e1) continue;
      quads.push({ z: (e0[0].z + e0[1].z + e1[0].z + e1[1].z) / 4, pts: [e0[0], e0[1], e1[1], e1[0]] });
    }
    return quads;
  }

  private fillQuads(quads: Quad[], colorFn: (z: number) => string) {
    const c = this.ctx;
    quads.sort((a, b) => b.z - a.z);
    c.lineWidth = 1;
    c.lineJoin = 'round';
    for (const q of quads) {
      const col = colorFn(q.z);
      c.fillStyle = col;
      c.strokeStyle = col; // hides anti-aliasing seams between quads
      c.beginPath();
      q.pts.forEach((p, i) => {
        const [sx, sy] = this.project(p);
        if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy);
      });
      c.closePath();
      c.fill();
      c.stroke();
    }
  }

  /* ---------------- backgrounds ---------------- */

  drawVideo(video: HTMLVideoElement) {
    const c = this.ctx;
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, H);
    if (video.readyState < 2 || !video.videoWidth) return;
    const k = Math.max(W / video.videoWidth, H / video.videoHeight);
    const dw = video.videoWidth * k, dh = video.videoHeight * k;
    c.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }

  drawScene(tr: Track, st: TrackState) {
    const c = this.ctx;
    const cam = this.cam();
    const car: Pose = { x: st.x, y: st.y, h: st.h, s: st.s };

    const sky = c.createLinearGradient(0, 0, 0, cam.hor);
    sky.addColorStop(0, '#5d93c9');
    sky.addColorStop(1, '#c9dbe6');
    c.fillStyle = sky;
    c.fillRect(0, 0, W, cam.hor + 1);

    const hills = [
      { amp: 34, base: 26, col: '#9fb3b4', k: [3, 7, 11], ph: 0.0 },
      { amp: 22, base: 10, col: '#7f9a86', k: [5, 9, 13], ph: 1.7 },
    ];
    for (const L of hills) {
      c.fillStyle = L.col;
      c.beginPath();
      c.moveTo(0, cam.hor + 1);
      for (let px = 0; px <= W; px += 8) {
        const u = (px - W / 2) / cam.f + st.h + L.ph;
        const n = Math.sin(L.k[0] * u) * 0.5 + Math.sin(L.k[1] * u) * 0.3 + Math.sin(L.k[2] * u) * 0.2;
        c.lineTo(px, cam.hor - L.base - L.amp * (0.5 + 0.5 * n));
      }
      c.lineTo(W, cam.hor + 1);
      c.fill();
    }

    const ground = c.createLinearGradient(0, cam.hor, 0, H);
    ground.addColorStop(0, '#a9b9a2');
    ground.addColorStop(0.08, '#7d9663');
    ground.addColorStop(1, '#4f6b38');
    c.fillStyle = ground;
    c.fillRect(0, cam.hor, W, H - cam.hor);

    const poses: Pose[] = [];
    for (let s = st.s - 8; s <= st.s + 320; s += s - st.s < 40 ? 2 : 4) poses.push(poseAtExt(tr, s));

    // Side streets at nearby maneuvers so the turns have somewhere to go.
    const crosses: Pose[][] = [];
    for (const step of tr.steps) {
      if (step.type === 'arrive' || Math.abs(step.s - st.s) > 320) continue;
      const P = pointAt(tr, step.s);
      const hin = headingAt(tr, step.s - 25), hout = headingAt(tr, step.s + 25);
      const line = (h: number, from: number, to: number) => {
        const out: Pose[] = [];
        for (let d = from; d <= to; d += 6) out.push({ x: P.x + Math.sin(h) * d, y: P.y + Math.cos(h) * d, h, s: d });
        return out;
      };
      crosses.push(line(hout, -160, 160));
      crosses.push(line(hin, 0, 160));
    }

    let surface = this.bandQuads(poses, -ROAD_HALF, ROAD_HALF, car);
    for (const cr of crosses) surface = surface.concat(this.bandQuads(cr, -ROAD_HALF, ROAD_HALF, car));
    this.fillQuads(surface, (z) => mix([58, 62, 68], HAZE, z / 420));

    const turns = tr.steps.filter((x) => x.type !== 'arrive' && !x.type.startsWith('slight') && x.type !== 'straight');
    const notAtJunction = (p: Pose) => !turns.some((x) => Math.abs(x.s - p.s) < 16);
    const marks = [
      ...this.bandQuads(poses, ROAD_HALF - 0.35, ROAD_HALF - 0.2, car, notAtJunction),
      ...this.bandQuads(poses, -ROAD_HALF + 0.2, -ROAD_HALF + 0.35, car, notAtJunction),
      ...this.bandQuads(poses, -0.08, 0.08, car, (p) => ((p.s % 12) + 12) % 12 < 5),
    ];
    this.fillQuads(marks, (z) => mix([236, 236, 230], HAZE, z / 300));

    // Trees
    const sprites: { c: Cam; r: number }[] = [];
    const SPACING = 26;
    for (let k = Math.floor((st.s - 10) / SPACING); k <= (st.s + 300) / SPACING; k++) {
      const sk = k * SPACING;
      if (tr.steps.some((x) => x.type !== 'arrive' && Math.abs(x.s - sk) < 22)) continue;
      for (const side of [-1, 1]) {
        const r = hash(k * 2 + (side > 0 ? 1 : 0) + Math.round(tr.length));
        if (r < 0.25) continue;
        const pose = poseAtExt(tr, sk + r * 10);
        const cc = this.toCam(lateral(pose, side * (ROAD_HALF + 4 + r * 9)), car);
        if (cc.z < NEAR + 1) continue;
        sprites.push({ c: cc, r });
      }
    }
    sprites.sort((a, b) => b.c.z - a.c.z);
    for (const { c: cc, r } of sprites) {
      const [sx, sy] = this.project(cc);
      const m = cam.f / cc.z;
      const fog = cc.z / 340;
      const trunkH = (2 + r * 1.5) * m, canopy = (1.8 + r * 1.6) * m;
      c.fillStyle = mix([92, 70, 52], HAZE, fog);
      c.fillRect(sx - 0.15 * m, sy - trunkH, 0.3 * m, trunkH);
      c.fillStyle = mix(r > 0.6 ? [58, 104, 52] : [74, 122, 60], HAZE, fog);
      c.beginPath();
      c.ellipse(sx, sy - trunkH - canopy * 0.7, canopy, canopy * 1.15, 0, 0, Math.PI * 2);
      c.fill();
    }

    // Car hood and vignette
    c.fillStyle = '#121417';
    c.beginPath();
    c.moveTo(0, H);
    c.lineTo(0, H - 18);
    c.quadraticCurveTo(W / 2, H - 70, W, H - 18);
    c.lineTo(W, H);
    c.fill();
    const vig = c.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.35)');
    c.fillStyle = vig;
    c.fillRect(0, 0, W, H);
  }

  /* ---------------- directions on the road ---------------- */

  drawRoadArrows(tr: Track, st: TrackState, time: number) {
    const c = this.ctx;
    const show = 260;
    if (st.arrived || st.distToNext > show) return;
    const car: Pose = { x: st.x, y: st.y, h: st.h, s: st.s };
    const end = st.next.type === 'arrive' ? tr.length : st.next.s + 32;
    const SPACING = 7;
    const marks: { s: number; pts: Cam[]; z: number }[] = [];
    for (let s = Math.ceil((st.s + 5) / SPACING) * SPACING; s <= Math.min(end, st.s + show); s += SPACING) {
      const pose = poseAtExt(tr, s);
      const ctr = lateral(pose, LANE);
      const fx = Math.sin(pose.h), fy = Math.cos(pose.h), rx = Math.cos(pose.h), ry = -Math.sin(pose.h);
      const pts = CHEVRON.map(([u, v]) =>
        this.toCam({ x: ctr.x + rx * u * 0.85 + fx * v * 1.7, y: ctr.y + ry * u * 0.85 + fy * v * 1.7 }, car));
      if (pts.some((p) => p.z < NEAR + 0.5)) continue;
      marks.push({ s, pts, z: pts[1].z });
    }
    marks.sort((a, b) => b.z - a.z);

    const approach = clamp((show - st.distToNext) / 60, 0, 1);
    c.save();
    c.shadowColor = 'rgba(53, 214, 255, 0.9)';
    c.shadowBlur = 14;
    for (const m of marks) {
      const pulse = 0.65 + 0.35 * Math.sin(m.s * 0.35 - time * 7);
      const a = approach * clamp(1.15 - m.z / 200, 0.15, 1) * pulse;
      c.fillStyle = `rgba(53, 214, 255, ${a.toFixed(3)})`;
      c.beginPath();
      m.pts.forEach((p, i) => {
        const [sx, sy] = this.project(p);
        if (i) c.lineTo(sx, sy); else c.moveTo(sx, sy);
      });
      c.closePath();
      c.fill();
    }
    c.restore();

    if (st.next.type === 'arrive') {
      const pose = poseAtExt(tr, tr.length);
      const cc = this.toCam(lateral(pose, LANE), car);
      if (cc.z > NEAR + 1) {
        const [sx, sy] = this.project(cc);
        const m = this.cam().f / cc.z;
        const hgt = 3.2 * m;
        c.save();
        c.shadowColor = 'rgba(0,0,0,0.5)';
        c.shadowBlur = 8;
        c.fillStyle = '#ff5a5f';
        c.fillRect(sx - 0.06 * m, sy - hgt, 0.12 * m, hgt);
        c.beginPath();
        c.arc(sx, sy - hgt, 0.75 * m, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = '#fff';
        c.beginPath();
        c.arc(sx, sy - hgt, 0.3 * m, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
    }
  }

  /* ---------------- HUD panels ---------------- */

  private rr(x: number, y: number, w: number, h: number, r: number) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  private panel(x: number, y: number, w: number, h: number) {
    const c = this.ctx;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.35)';
    c.shadowBlur = 16;
    c.fillStyle = 'rgba(12, 16, 22, 0.72)';
    this.rr(x, y, w, h, 14);
    c.fill();
    c.restore();
  }

  private text(str: string, x: number, y: number, size: number,
    o: { weight?: number; color?: string; align?: CanvasTextAlign; mono?: boolean; maxWidth?: number } = {}) {
    const c = this.ctx;
    c.font = `${o.weight || 400} ${size}px ${o.mono ? MONO : FONT}`;
    c.fillStyle = o.color || '#fff';
    c.textAlign = o.align || 'left';
    c.textBaseline = 'alphabetic';
    if (o.maxWidth) {
      let s = str;
      while (s.length > 3 && c.measureText(s).width > o.maxWidth) s = s.slice(0, -2);
      if (s !== str) str = s.replace(/\s+$/, '') + '…';
    }
    c.fillText(str, x, y);
  }

  private speedValue(v: number) { return Math.round(this.opt.units === 'metric' ? v * 3.6 : v * 2.23694); }
  private limitValue(kmh: number) { return this.opt.units === 'metric' ? kmh : Math.round(kmh / 1.609344 / 5) * 5; }

  drawTurnIcon(type: StepType, cx: number, cy: number, size: number, color: string, holeColor = '#13866b') {
    const c = this.ctx;
    c.save();
    c.translate(cx, cy);
    c.scale(size / 100, size / 100);
    c.strokeStyle = color;
    c.fillStyle = color;
    c.lineWidth = 13;
    c.lineCap = 'round';
    c.lineJoin = 'round';

    if (type === 'arrive') {
      c.beginPath();
      c.arc(0, -12, 26, Math.PI * 0.85, Math.PI * 0.15);
      c.lineTo(0, 40);
      c.closePath();
      c.fill();
      c.fillStyle = holeColor;
      c.beginPath();
      c.arc(0, -12, 10, 0, Math.PI * 2);
      c.fill();
      c.restore();
      return;
    }

    const side = type.includes('left') ? -1 : 1;
    const kind = type.replace(/-(left|right)$/, '').replace(/^(left|right)$/, 'turn');
    let end: [number, number], dir: [number, number];
    c.beginPath();
    if (kind === 'straight') {
      c.moveTo(0, 44); c.lineTo(0, -22);
      end = [0, -22]; dir = [0, -1];
    } else if (kind === 'slight') {
      c.moveTo(-10 * side, 44); c.lineTo(-10 * side, 10); c.lineTo(14 * side, -20);
      end = [14 * side, -20]; dir = [0.62 * side, -0.78];
    } else if (kind === 'sharp') {
      c.moveTo(-16 * side, 44); c.lineTo(-16 * side, -14);
      c.quadraticCurveTo(-16 * side, -36, 4 * side, -22); c.lineTo(14 * side, 0);
      end = [14 * side, 0]; dir = [0.45 * side, 0.89];
    } else {
      c.moveTo(-14 * side, 44); c.lineTo(-14 * side, 0);
      c.quadraticCurveTo(-14 * side, -22, 10 * side, -22);
      end = [10 * side, -22]; dir = [side, 0];
    }
    c.stroke();
    const n = [-dir[1], dir[0]];
    c.beginPath();
    c.moveTo(end[0] + dir[0] * 24, end[1] + dir[1] * 24);
    c.lineTo(end[0] + n[0] * 20, end[1] + n[1] * 20);
    c.lineTo(end[0] - n[0] * 20, end[1] - n[1] * 20);
    c.closePath();
    c.fill();
    c.restore();
  }

  drawBanner(tr: Track, st: TrackState) {
    const c = this.ctx;
    const w = 600, h = 108, x = (W - w) / 2, y = 22;
    this.panel(x, y, w, h);
    c.save();
    this.rr(x, y, w, h, 14);
    c.clip();
    c.fillStyle = st.arrived ? '#2c7a4b' : '#13866b';
    c.fillRect(x, y, h, h);
    c.restore();

    const type: StepType = st.arrived ? 'arrive' : st.next.type;
    this.drawTurnIcon(type, x + h / 2, y + h / 2, 76, '#fff', st.arrived ? '#2c7a4b' : '#13866b');

    const tx = x + h + 22;
    if (st.arrived) {
      this.text('You have arrived', tx, y + 50, 34, { weight: 700 });
      this.text(tr.destination || 'Destination', tx, y + 84, 20, { color: '#c9d1d9', maxWidth: w - h - 40 });
      return;
    }
    const d = st.distToNext;
    this.text(d < 30 ? 'Now' : fmtDist(d, this.opt.units), tx, y + 50, 38, { weight: 700 });
    this.text(instructionFor(st.next, tr.destination), tx, y + 84, 22, { color: '#dbe4ec', maxWidth: w - h - 120 });

    if (st.after && st.after.s - st.next.s < 250) {
      const bx = x + w - 84, by = y + 22;
      c.fillStyle = 'rgba(255,255,255,0.08)';
      this.rr(bx, by, 64, 64, 10);
      c.fill();
      this.text('then', bx + 32, by + 16, 12, { color: '#9fb0bf', align: 'center' });
      this.drawTurnIcon(st.after.type, bx + 32, by + 40, 34, '#dbe4ec', '#2a3138');
    }
  }

  drawSpeed(st: TrackState) {
    const c = this.ctx;
    const cx = 128, cy = H - 120, r = 88;
    this.panel(cx - r - 18, cy - r - 18, 2 * r + 36 + (st.limit ? 98 : 0), 2 * r + 36);

    const vDisp = this.speedValue(st.v);
    const vmaxDisp = this.opt.units === 'metric' ? 160 : 100;
    const over = st.limit != null && st.v * 3.6 > st.limit + 3;
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    c.lineCap = 'round';
    c.lineWidth = 10;
    c.strokeStyle = 'rgba(255,255,255,0.14)';
    c.beginPath();
    c.arc(cx, cy, r - 8, a0, a1);
    c.stroke();
    c.strokeStyle = over ? '#ff4d4d' : '#35d6ff';
    c.beginPath();
    c.arc(cx, cy, r - 8, a0, a0 + (a1 - a0) * clamp(vDisp / vmaxDisp, 0, 1));
    c.stroke();
    if (st.limit != null) {
      const la = a0 + (a1 - a0) * clamp(this.limitValue(st.limit) / vmaxDisp, 0, 1);
      c.strokeStyle = '#ff4d4d';
      c.lineWidth = 4;
      c.beginPath();
      c.moveTo(cx + Math.cos(la) * (r - 20), cy + Math.sin(la) * (r - 20));
      c.lineTo(cx + Math.cos(la) * (r + 2), cy + Math.sin(la) * (r + 2));
      c.stroke();
    }
    c.lineCap = 'butt';
    this.text(String(vDisp), cx, cy + 14, 58, { weight: 700, align: 'center', color: over ? '#ff6b6b' : '#fff' });
    this.text(this.opt.units === 'metric' ? 'km/h' : 'mph', cx, cy + 44, 16, { align: 'center', color: '#9fb0bf' });

    if (st.limit != null) {
      const sx = cx + r + 58, sy = cy + 4, sr = 38;
      const flash = over && Math.floor(performance.now() / 400) % 2 === 0;
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(sx, sy, sr, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 8;
      c.strokeStyle = flash ? '#ff9a9a' : '#d7262c';
      c.beginPath();
      c.arc(sx, sy, sr - 4, 0, Math.PI * 2);
      c.stroke();
      this.text(String(this.limitValue(st.limit)), sx, sy + 11, 30, { weight: 800, align: 'center', color: '#111' });
    }
  }

  drawInfo(st: TrackState) {
    const x = 22, y = 22, w = 300, h = 108;
    this.panel(x, y, w, h);
    this.text(st.street || 'Unknown road', x + 18, y + 38, 24, { weight: 700, maxWidth: w - 36 });
    const lat = `${Math.abs(st.lat).toFixed(5)}° ${st.lat >= 0 ? 'N' : 'S'}`;
    const lon = `${Math.abs(st.lon).toFixed(5)}° ${st.lon >= 0 ? 'E' : 'W'}`;
    this.text(`${lat}  ${lon}`, x + 18, y + 66, 14, { mono: true, color: '#b8c4cf' });
    const date = st.clock.toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
    this.text(`${date}  ${fmtClock(st.clock)}`, x + 18, y + 90, 14, { mono: true, color: '#b8c4cf' });
  }

  drawTrip(tr: Track, st: TrackState) {
    const w = 260, h = 108, x = W - 22 - w, y = 22;
    this.panel(x, y, w, h);
    this.text(tr.destination ? `To ${tr.destination}` : 'To end of drive', x + 18, y + 32, 15, { color: '#9fb0bf', maxWidth: w - 36 });
    this.text(`${fmtDur(st.remainingTime)} · ${fmtDist(st.remaining, this.opt.units)}`, x + 18, y + 64, 26, { weight: 700, maxWidth: w - 36 });
    const eta = new Date(st.clock.getTime() + st.remainingTime * 1000);
    this.text(`Arrive ${fmtClock(eta, false)}`, x + 18, y + 90, 15, { color: '#b8c4cf' });
  }

  drawMinimap(tr: Track, st: TrackState) {
    const c = this.ctx;
    const size = 250, x0 = W - 22 - size, y0 = H - 22 - size;
    const k = 0.7;
    this.panel(x0, y0, size, size);
    c.save();
    this.rr(x0, y0, size, size, 14);
    c.clip();
    c.fillStyle = '#16202b';
    c.fillRect(x0, y0, size, size);

    const cx = x0 + size / 2, cy = y0 + size * 0.64;
    c.translate(cx, cy);
    c.rotate(-st.h);
    const P = (p: { x: number; y: number }): [number, number] => [(p.x - st.x) * k, -(p.y - st.y) * k];

    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.lineWidth = 1;
    const G = 80, ext = 420;
    for (let gx = Math.floor((st.x - ext) / G) * G; gx < st.x + ext; gx += G) {
      c.beginPath(); c.moveTo((gx - st.x) * k, -ext * k); c.lineTo((gx - st.x) * k, ext * k); c.stroke();
    }
    for (let gy = Math.floor((st.y - ext) / G) * G; gy < st.y + ext; gy += G) {
      c.beginPath(); c.moveTo(-ext * k, -(gy - st.y) * k); c.lineTo(ext * k, -(gy - st.y) * k); c.stroke();
    }

    const stride = Math.max(1, Math.floor(tr.path.length / 1500));
    const drawPath = (fromS: number, toS: number, color: string, width: number) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      const [sx, sy] = P(pointAt(tr, clamp(fromS, 0, tr.length)));
      c.moveTo(sx, sy);
      for (let i = 0; i < tr.path.length; i += stride) {
        const p = tr.path[i];
        if (p.s <= fromS || p.s >= toS) continue;
        const [px, py] = P(p);
        c.lineTo(px, py);
      }
      const [ex, ey] = P(pointAt(tr, clamp(toS, 0, tr.length)));
      c.lineTo(ex, ey);
      c.stroke();
    };
    drawPath(0, st.s, 'rgba(160,170,180,0.55)', 5);
    drawPath(st.s, tr.length, 'rgba(10,60,90,0.9)', 11);
    drawPath(st.s, tr.length, '#35d6ff', 6);

    if (!st.arrived && st.next.type !== 'arrive') {
      const [nx, ny] = P(pointAt(tr, st.next.s));
      c.fillStyle = '#fff';
      c.beginPath(); c.arc(nx, ny, 5, 0, Math.PI * 2); c.fill();
    }
    const [dx, dy] = P(pointAt(tr, tr.length));
    c.save();
    c.translate(dx, dy);
    c.rotate(st.h);
    c.fillStyle = '#ff5a5f';
    c.beginPath();
    c.arc(0, -16, 9, Math.PI * 0.85, Math.PI * 0.15);
    c.lineTo(0, 0);
    c.closePath();
    c.fill();
    c.restore();
    c.restore();

    // North indicator
    const nx = x0 + 22, ny = y0 + 24;
    c.save();
    c.translate(nx, ny);
    c.rotate(-st.h);
    c.fillStyle = '#ff5a5f';
    c.beginPath(); c.moveTo(0, -12); c.lineTo(6, 2); c.lineTo(-6, 2); c.closePath(); c.fill();
    c.fillStyle = '#c9d1d9';
    c.beginPath(); c.moveTo(0, 12); c.lineTo(6, 2); c.lineTo(-6, 2); c.closePath(); c.fill();
    c.restore();
    this.text('N', nx, ny + 28, 11, { align: 'center', color: '#9fb0bf', weight: 700 });

    c.save();
    c.translate(cx, cy);
    c.shadowColor = 'rgba(0,0,0,0.6)';
    c.shadowBlur = 6;
    c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(0, -14); c.lineTo(10, 10); c.lineTo(0, 4); c.lineTo(-10, 10); c.closePath(); c.fill();
    c.restore();
  }
}
