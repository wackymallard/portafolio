// Draws every app icon and the splash image from the one design below
// ("House radar": a house outline, radar rings, and a person's dot).
// Run with `pnpm --filter @homeradar/mobile icons` after changing the design;
// the PNGs it writes to assets/images are committed, so builds don't need it.
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

const out = fileURLToPath(new URL("../assets/images/", import.meta.url));
const svgDir = fileURLToPath(new URL("../assets/images/src/", import.meta.url));
mkdirSync(out, { recursive: true });
mkdirSync(svgDir, { recursive: true });

const C = {
  background: "#0F1419",
  backgroundTop: "#1F2B38",
  wall: "#E8EDF2",
  accent: "#4C9EFF",
};

const BACKGROUND = `
  <defs>
    <radialGradient id="bg" cx="50%" cy="35%" r="75%">
      <stop offset="0" stop-color="${C.backgroundTop}"/>
      <stop offset="1" stop-color="${C.background}"/>
    </radialGradient>
  </defs>
  <rect width="1024" height="1024" fill="url(#bg)"/>`;

/**
 * The mark on a 1024 canvas, centred on (512, 516).
 * `tone`: "color" (blue rings and dot), "gray" (shades for iOS's tinted icons),
 * or "white" (a single colour, for Android's themed icons).
 */
function mark({ tone = "color", scale = 1 } = {}) {
  const ring = tone === "white" ? "#FFFFFF" : tone === "gray" ? "#FFFFFF" : C.accent;
  const ringOpacity = tone === "white" ? [1, 1, 1] : tone === "gray" ? [0.7, 0.45, 0.25] : [0.85, 0.5, 0.25];
  const wall = tone === "color" ? C.wall : "#FFFFFF";
  const dot = tone === "color" ? C.accent : "#FFFFFF";
  // A themed (single-colour) icon can't show a dark outline, so cut a gap instead.
  const dotCut =
    tone === "color"
      ? `<circle cx="590" cy="560" r="52" fill="none" stroke="${C.background}" stroke-width="10"/>`
      : "";
  const glow =
    tone === "color"
      ? `<radialGradient id="glow" cx="50%" cy="50%" r="50%">
           <stop offset="0" stop-color="${C.accent}" stop-opacity="0.55"/>
           <stop offset="1" stop-color="${C.accent}" stop-opacity="0"/>
         </radialGradient>`
      : "";
  const ringWidth = tone === "white" ? 30 : 22;
  return `
  <defs>
    ${glow}
    <clipPath id="inside"><path d="M262 470 L512 270 L762 470 L762 770 L262 770 Z"/></clipPath>
    <mask id="dotGap" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">
      <rect width="1024" height="1024" fill="#fff"/>
      ${tone === "color" ? "" : `<circle cx="590" cy="560" r="74" fill="#000"/>`}
    </mask>
  </defs>
  <g transform="translate(512 516) scale(${scale}) translate(-512 -516)">
    <g clip-path="url(#inside)" mask="url(#dotGap)" fill="none" stroke="${ring}" stroke-linecap="round">
      <circle cx="300" cy="740" r="150" stroke-width="${ringWidth}" stroke-opacity="${ringOpacity[0]}"/>
      <circle cx="300" cy="740" r="270" stroke-width="${ringWidth}" stroke-opacity="${ringOpacity[1]}"/>
      <circle cx="300" cy="740" r="390" stroke-width="${ringWidth}" stroke-opacity="${ringOpacity[2]}"/>
    </g>
    ${tone === "color" ? `<circle cx="590" cy="560" r="120" fill="url(#glow)"/>` : ""}
    <circle cx="590" cy="560" r="52" fill="${dot}"/>
    ${dotCut}
    <path d="M232 486 L512 262 L792 486 M262 470 L262 770 L762 770 L762 470" fill="none" stroke="${wall}"
      stroke-width="44" stroke-linecap="round" stroke-linejoin="round"/>
  </g>`;
}

const svg = (body, w = 1024, h = 1024) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;

// --- PNG writing (RGB when opaque: the App Store refuses icons with an alpha channel) ---

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(rgba, width, height, { opaque }) {
  const channels = opaque ? 3 : 4;
  const raw = Buffer.alloc((width * channels + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * channels + 1);
    raw[row] = 0; // no filter
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4;
      const d = row + 1 + x * channels;
      raw[d] = rgba[s];
      raw[d + 1] = rgba[s + 1];
      raw[d + 2] = rgba[s + 2];
      if (!opaque) raw[d + 3] = rgba[s + 3];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = opaque ? 2 : 6; // RGB or RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const fontFiles = [
  fileURLToPath(
    new URL("../../../node_modules/@expo-google-fonts/space-grotesk/700Bold/SpaceGrotesk_700Bold.ttf", import.meta.url),
  ),
  fileURLToPath(new URL("../../../node_modules/@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf", import.meta.url)),
];

function render(name, markup, { width = 1024, opaque = false, keepSvg = true } = {}) {
  if (keepSvg) writeFileSync(`${svgDir}${name}.svg`, markup);
  const resvg = new Resvg(markup, {
    fitTo: { mode: "width", value: width },
    font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "Inter" },
  });
  const image = resvg.render();
  writeFileSync(`${out}${name}.png`, encodePng(image.pixels, image.width, image.height, { opaque }));
  console.log(`assets/images/${name}.png  ${image.width}×${image.height}${opaque ? "  (no alpha)" : ""}`);
}

// iOS: the App Store icon (opaque), plus iOS 18's dark and tinted home-screen styles,
// which use a transparent background that the system fills in.
render("icon", svg(BACKGROUND + mark()), { opaque: true });
render("icon-dark", svg(mark()));
render("icon-tinted", svg(mark({ tone: "gray" })));

// Android adaptive icon: launchers crop the 108 dp layer to a circle, squircle or
// square showing the middle 66 dp, so the mark is shrunk to fit inside that.
render("adaptive-foreground", svg(mark({ scale: 0.72 })));
render("adaptive-background", svg(BACKGROUND), { opaque: true });
render("adaptive-monochrome", svg(mark({ tone: "white", scale: 0.72 })));

// Splash screen: the mark alone on the app's background colour (set in app.config.ts).
render("splash", svg(mark()), { width: 600 });

// Web: browser tab and the icon a tablet shows for "Add to Home Screen".
render("favicon", svg(BACKGROUND + mark({ scale: 1.12 })), { width: 64, opaque: true, keepSvg: false });
render("apple-touch-icon", svg(BACKGROUND + mark()), { width: 180, opaque: true, keepSvg: false });

// Google Play: the 512 px store icon and the 1024×500 feature graphic.
render("play-icon", svg(BACKGROUND + mark()), { width: 512, opaque: true, keepSvg: false });
render(
  "play-feature-graphic",
  svg(
    `<defs>
      <radialGradient id="fbg" cx="30%" cy="40%" r="90%">
        <stop offset="0" stop-color="${C.backgroundTop}"/>
        <stop offset="1" stop-color="${C.background}"/>
      </radialGradient>
    </defs>
    <rect width="1024" height="500" fill="url(#fbg)"/>
    <g transform="translate(40 -14) scale(0.52)">${mark()}</g>
    <text x="498" y="236" font-family="Space Grotesk" font-weight="700" font-size="76" fill="${C.wall}">HomeRadar</text>
    <text x="500" y="296" font-family="Inter" font-weight="500" font-size="30" fill="#9AA7B4">Who's home, room by room.</text>`,
    1024,
    500,
  ),
  { opaque: true },
);

