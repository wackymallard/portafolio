import { HOUSE_FT, SAMPLE_DOORS, SAMPLE_RADARS } from "./sampleHome";

/**
 * Draws the sample house (sampleHome.ts) as a printable floor plan, in feet.
 * docs/sample-plan.svg is this; docs/sample-plan.png is it rendered by a
 * browser (open the SVG and save a screenshot, 2220 × 1992 px).
 *
 *   pnpm --filter @homeradar/bridge sample-plan
 */

export const SAMPLE_PLAN_PX_PER_FOOT = 60;
const MARGIN = { l: 3.4, t: 4.6, r: 1.6, b: 4.6 };

export function samplePlanSvg(): { svg: string; widthPx: number; heightPx: number } {
  const W = HOUSE_FT.width;
  const H = HOUSE_FT.height;
  const ink = "#1f2328";
  const furn = "#8c959f";
  const soft = "#57606a";
  const font = `font-family="Inter, Helvetica, Arial, sans-serif"`;
  const out: string[] = [];
  const n = (v: number) => +v.toFixed(3);
  const rect = (x1: number, y1: number, x2: number, y2: number, a = "") =>
    out.push(`<rect x="${n(Math.min(x1, x2))}" y="${n(Math.min(y1, y2))}" width="${n(Math.abs(x2 - x1))}" height="${n(Math.abs(y2 - y1))}" ${a}/>`);
  const line = (x1: number, y1: number, x2: number, y2: number, a = "") => out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" ${a}/>`);
  const circle = (cx: number, cy: number, r: number, a = "") => out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" ${a}/>`);
  const text = (x: number, y: number, s: string, a = "") => out.push(`<text x="${n(x)}" y="${n(y)}" ${a}>${s}</text>`);

  // Walls: outer 6 in, inside the 32 × 24 ft outline; inner 4 in, centred on the room edges.
  const OUT = 0.5;
  const IN = 1 / 3;
  out.push(`<g fill="${ink}">`);
  rect(0, 0, W, OUT);
  rect(0, H - OUT, W, H);
  rect(0, 0, OUT, H);
  rect(W - OUT, 0, W, H);
  const wallX = (x: number, y1: number, y2: number) => rect(x - IN / 2, y1, x + IN / 2, y2);
  const wallY = (y: number, x1: number, x2: number) => rect(x1, y - IN / 2, x2, y + IN / 2);
  wallX(11, OUT, 12); // kitchen | living room
  wallY(12, OUT, W - OUT); // front rooms | back rooms
  wallX(15, 12, H - OUT); // bedroom | office
  wallY(17, 26, W - OUT); // office | bath
  wallX(26, 17, H - OUT);
  out.push(`</g>`);

  // Openings: a white cut, then the door leaf and its swing.
  const cut = (x1: number, y1: number, x2: number, y2: number) => rect(x1, y1, x2, y2, `fill="#fff"`);
  const leaf = `stroke="${ink}" stroke-width="0.09" fill="none"`;
  const swing = `stroke="${ink}" stroke-width="0.045" fill="none" stroke-dasharray="0.18 0.12"`;
  /** A door hinged at h, drawn open to o, closing onto c. */
  function door(h: { x: number; y: number }, o: { x: number; y: number }, c: { x: number; y: number }) {
    line(h.x, h.y, o.x, o.y, leaf);
    const r = Math.hypot(o.x - h.x, o.y - h.y);
    let delta = Math.atan2(c.y - h.y, c.x - h.x) - Math.atan2(o.y - h.y, o.x - h.x);
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta <= -Math.PI) delta += 2 * Math.PI;
    out.push(`<path d="M ${n(o.x)} ${n(o.y)} A ${n(r)} ${n(r)} 0 0 ${delta > 0 ? 1 : 0} ${n(c.x)} ${n(c.y)}" ${swing}/>`);
  }
  const d = SAMPLE_DOORS;
  const pad = 0.05;
  cut(d.kitchenLiving.at - IN, d.kitchenLiving.from, d.kitchenLiving.at + IN, d.kitchenLiving.to);
  door({ x: 11, y: d.kitchenLiving.to }, { x: 11 + 2.75, y: d.kitchenLiving.to }, { x: 11, y: d.kitchenLiving.from });
  cut(d.livingBedroom.from, 12 - IN, d.livingBedroom.to, 12 + IN);
  door({ x: d.livingBedroom.from, y: 12 }, { x: d.livingBedroom.from, y: 12 + 2.75 }, { x: d.livingBedroom.to, y: 12 });
  cut(d.livingOffice.from, 12 - IN, d.livingOffice.to, 12 + IN);
  door({ x: d.livingOffice.to, y: 12 }, { x: d.livingOffice.to, y: 12 + 2.75 }, { x: d.livingOffice.from, y: 12 });
  cut(26 - IN, d.officeBath.from, 26 + IN, d.officeBath.to);
  door({ x: 26, y: d.officeBath.to }, { x: 26 + 2.5, y: d.officeBath.to }, { x: 26, y: d.officeBath.from });
  cut(W - OUT - pad, d.front.from, W + pad, d.front.to);
  door({ x: W - OUT / 2, y: d.front.to }, { x: W - OUT / 2 - 3, y: d.front.to }, { x: W - OUT / 2, y: d.front.from });

  // Windows: a white cut with three thin lines.
  const thin = `stroke="${ink}" stroke-width="0.06"`;
  function windowH(x1: number, x2: number, y: number) {
    cut(x1, y, x2, y + OUT);
    for (const yy of [y + 0.03, y + OUT / 2, y + OUT - 0.03]) line(x1, yy, x2, yy, thin);
    line(x1, y, x1, y + OUT, thin);
    line(x2, y, x2, y + OUT, thin);
  }
  function windowV(y1: number, y2: number, x: number) {
    cut(x, y1, x + OUT, y2);
    for (const xx of [x + 0.03, x + OUT / 2, x + OUT - 0.03]) line(xx, y1, xx, y2, thin);
    line(x, y1, x + OUT, y1, thin);
    line(x, y2, x + OUT, y2, thin);
  }
  windowH(2.5, 4.5, 0);
  windowH(7, 9.5, 0);
  windowH(14, 18, 0);
  windowH(25, 29, 0);
  windowH(2, 5, H - OUT);
  windowH(10, 13, H - OUT);
  windowH(17, 21, H - OUT);
  windowH(28, 30, H - OUT);
  windowV(8, 10.5, W - OUT);
  windowV(13, 16, W - OUT);

  // Furniture.
  const f = `fill="none" stroke="${furn}" stroke-width="0.075"`;
  // Kitchen: counters along the top and left, sink, fridge, table.
  rect(0.5, 0.5, 9, 2.4, f);
  rect(0.5, 2.4, 2.4, 7.5, f);
  rect(5.6, 0.8, 7.4, 2.1, `${f} rx="0.2"`);
  circle(6.5, 1.45, 0.12, f);
  rect(9.2, 0.5, 10.75, 2.6, f);
  line(9.2, 2.3, 10.75, 2.3, f);
  circle(6.5, 7.5, 1.5, f);
  for (const [x, y] of [[6.5, 5.4], [6.5, 9.6], [4.4, 7.5], [8.6, 7.5]] as const) circle(x, y, 0.5, f);
  // Living room: TV, coffee table, sofa, armchair.
  rect(23, 0.6, 28, 1.4, f);
  rect(21, 4.4, 25, 6, `${f} rx="0.15"`);
  rect(19.5, 8, 27, 11, `${f} rx="0.25"`);
  line(19.5, 10.2, 27, 10.2, f);
  line(20.3, 8, 20.3, 10.2, f);
  line(26.2, 8, 26.2, 10.2, f);
  line(23.25, 8, 23.25, 10.2, f);
  rect(13.2, 2.8, 15.8, 5.4, `${f} rx="0.25"`);
  line(13.2, 3.5, 15.8, 3.5, f);
  // Bedroom: bed with pillows, nightstands, wardrobe, dresser.
  rect(0.5, 15, 7, 20.5, f);
  line(2.6, 15, 2.6, 20.5, f);
  rect(0.85, 15.4, 2.3, 17.5, `${f} rx="0.2"`);
  rect(0.85, 18, 2.3, 20.1, `${f} rx="0.2"`);
  rect(0.5, 13.4, 1.9, 14.8, f);
  rect(0.5, 20.7, 1.9, 22.1, f);
  rect(3.5, 12.2, 10, 14, f);
  line(6.75, 12.2, 6.75, 14, f);
  rect(1, 22.3, 5, 23.5, f);
  // Office: desk and chair, bookshelf, reading chair.
  rect(17.5, 21.7, 22.5, 23.5, f);
  circle(20, 20.6, 0.75, f);
  rect(26.5, 12.2, 31.5, 13.4, f);
  for (const x of [27.75, 29, 30.25]) line(x, 12.2, x, 13.4, f);
  circle(29, 15.2, 1, f);
  // Bath: tub, toilet, vanity.
  rect(29, 17.2, 31.5, 22, `${f} rx="0.3"`);
  rect(26.4, 22.1, 27.6, 23.5, `${f} rx="0.3"`);
  rect(28.6, 22.6, 31.5, 23.5, f);

  // Radars: a small bar on the wall, facing into the room, with its view fanned out.
  const radarInk = "#1f6feb";
  for (const radar of SAMPLE_RADARS.filter((r) => r.floor === "main")) {
    const a = (radar.facingDeg * Math.PI) / 180;
    const fx = Math.cos(a);
    const fy = Math.sin(a);
    // Sit on the inside face of the wall.
    const depth = radar.at.y === 0 || radar.at.y === H || radar.at.x === 0 || radar.at.x === W ? OUT : IN / 2;
    const cx = radar.at.x + fx * (depth + 0.18);
    const cy = radar.at.y + fy * (depth + 0.18);
    const along = { x: -fy, y: fx };
    const half = 0.6;
    out.push(
      `<polygon points="${[
        [cx + along.x * half - fx * 0.18, cy + along.y * half - fy * 0.18],
        [cx - along.x * half - fx * 0.18, cy - along.y * half - fy * 0.18],
        [cx - along.x * half + fx * 0.18, cy - along.y * half + fy * 0.18],
        [cx + along.x * half + fx * 0.18, cy + along.y * half + fy * 0.18],
      ]
        .map(([x, y]) => `${n(x!)},${n(y!)}`)
        .join(" ")}" fill="${radarInk}"/>`,
    );
    const fan = `stroke="${radarInk}" stroke-width="0.05" stroke-dasharray="0.2 0.15"`;
    for (const side of [-1, 1]) {
      const b = a + (side * Math.PI) / 3;
      line(cx, cy, cx + Math.cos(b) * 2.6, cy + Math.sin(b) * 2.6, fan);
    }
    out.push(`<path d="M ${n(cx + Math.cos(a - Math.PI / 3) * 2.6)} ${n(cy + Math.sin(a - Math.PI / 3) * 2.6)} A 2.6 2.6 0 0 1 ${n(cx + Math.cos(a + Math.PI / 3) * 2.6)} ${n(cy + Math.sin(a + Math.PI / 3) * 2.6)}" fill="none" ${fan}/>`);
    // Beside the bar along the wall, far enough out to clear the fan (which opens at 60°).
    const labelFont = `${font} font-weight="600" font-size="0.5" fill="${radarInk}"`;
    if (Math.abs(fy) > 0.5) {
      text(cx + along.x * 2.4, cy + fy * 0.45 + 0.18, "radar", `${labelFont} text-anchor="middle"`);
    } else {
      text(cx + fx * 0.15, cy + along.y * 2.9 + 0.18, "radar", `${labelFont} text-anchor="${fx > 0 ? "start" : "end"}"`);
    }
  }

  // Room names, small and in free corners: the app writes its own names at the
  // top of each room and markers in the middle, so these keep out of the way.
  const name = (anchor: string) => `${font} font-weight="600" font-size="0.62" fill="${soft}" text-anchor="${anchor}"`;
  text(1, 11.3, "Kitchen", name("start"));
  text(31, 11.3, "Living Room", name("end"));
  text(14.3, 22.9, "Bedroom", name("end"));
  text(25.4, 22.9, "Office", name("end"));
  text(26.7, 18.1, "Bath", name("start"));

  // Dimension lines.
  const dim = `stroke="${ink}" stroke-width="0.06"`;
  const bold = (size: number) => `${font} font-weight="700" font-size="${size}" fill="${ink}"`;
  line(0, -0.3, 0, -3.2, dim);
  line(W, -0.3, W, -3.2, dim);
  line(0, -2.8, W, -2.8, dim);
  line(-0.3, -2.5, 0.3, -3.1, dim);
  line(W - 0.3, -2.5, W + 0.3, -3.1, dim);
  text(W / 2, -3.15, "32 ft", `${bold(1)} text-anchor="middle"`);
  line(-0.3, 0, -2.1, 0, dim);
  line(-0.3, H, -2.1, H, dim);
  line(-1.6, 0, -1.6, H, dim);
  line(-1.9, -0.3, -1.3, 0.3, dim);
  line(-1.9, H - 0.3, -1.3, H + 0.3, dim);
  text(0, 0, "24 ft", `transform="translate(-1.95 ${H / 2}) rotate(-90)" ${bold(1)} text-anchor="middle"`);

  // Footer.
  text(0, H + 1.9, "Sample house · Main floor", bold(0.92));
  text(0, H + 3.05, "Scale: the top wall is 32 ft from corner to corner. Blue bars are the radars, each facing into its room.", `${font} font-size="0.6" fill="${soft}"`);

  const px = SAMPLE_PLAN_PX_PER_FOOT;
  const widthPx = Math.round((MARGIN.l + W + MARGIN.r) * px);
  const heightPx = Math.round((MARGIN.t + H + MARGIN.b) * px);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">
<rect width="100%" height="100%" fill="#fff"/>
<g transform="translate(${MARGIN.l * px} ${MARGIN.t * px}) scale(${px})">
${out.join("\n")}
</g>
</svg>
`;
  return { svg, widthPx, heightPx };
}
