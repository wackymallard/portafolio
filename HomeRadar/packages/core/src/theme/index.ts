/** Design tokens shared by the mobile app, the web dashboard and the bridge UI. */

export const colors = {
  background: "#0F1419",
  card: "#182029",
  cardRaised: "#1F2933",
  wall: "#3A4654",
  text: "#E8EDF2",
  muted: "#9AA7B4",
  unknown: "#C9D1D9",
  /** Primary action colour; the same as the first person colour. */
  accent: "#4C9EFF",
  danger: "#FF6B6B",
  /** Status: working (the "Live" chip). */
  ok: "#5CCB8A",
  /** Status: needs attention (bridge or Home Assistant offline). */
  warn: "#F2C94C",
  /** Text drawn on top of a bright person dot. */
  onPerson: "#0F1419",
} as const;

/**
 * Person colours in assignment order. The first two are from the brief; the
 * rest were picked to stay at least 4.5:1 against the background.
 */
export const personPalette = [
  "#4C9EFF", // blue
  "#F2994A", // orange
  "#5CCB8A", // green
  "#C792EA", // violet
  "#F27BAA", // pink
  "#3CC8C8", // teal
] as const;

export const fonts = {
  body: "Inter",
  heading: "Space Grotesk",
} as const;

export const radii = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/** Opacity of a room's tint while someone is in it. */
export const ROOM_TINT_OPACITY = 0.18;

export function personColor(index: number): string {
  return personPalette[index % personPalette.length]!;
}

/** "#RRGGBB" plus an alpha between 0 and 1, as "rgba(r, g, b, a)". */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = Number.parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * A colour matrix that turns a light floor plan (dark lines on white) into
 * one that sits on the dark theme: white becomes the background colour and
 * black becomes a soft wall colour. Feed it to an SVG feColorMatrix.
 */
export function darkPlanColorMatrix(
  background = colors.background,
  lines = "#A9B6C3",
): number[] {
  const rgb = (hex: string) => {
    const n = Number.parseInt(hex.replace("#", ""), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] as const;
  };
  const lo = rgb(background);
  const hi = rgb(lines);
  const row = (i: 0 | 1 | 2) => {
    const d = hi[i] - lo[i];
    // out = hi - d * luminance, so luminance 1 (white) -> lo, 0 (black) -> hi
    return [-d * 0.299, -d * 0.587, -d * 0.114, 0, hi[i]];
  };
  return [...row(0), ...row(1), ...row(2), 0, 0, 0, 1, 0];
}
