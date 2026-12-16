import { describe, expect, it } from "vitest";
import { colors, darkPlanColorMatrix, personPalette, withAlpha } from "../theme";
import { createPerson, initialsFor } from "../plan/people";

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("theme", () => {
  it("keeps every person colour readable on the background and card", () => {
    for (const color of personPalette) {
      expect(contrast(color, colors.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(color, colors.card)).toBeGreaterThanOrEqual(4.5);
      // the initial inside the dot
      expect(contrast(color, colors.onPerson)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("keeps text and muted text readable", () => {
    expect(contrast(colors.text, colors.background)).toBeGreaterThanOrEqual(7);
    expect(contrast(colors.muted, colors.card)).toBeGreaterThanOrEqual(4.5);
  });

  it("adds alpha to a hex colour", () => {
    expect(withAlpha("#4C9EFF", 0.18)).toBe("rgba(76, 158, 255, 0.18)");
  });

  it("maps a white plan to the background and black lines to a soft grey", () => {
    const m = darkPlanColorMatrix();
    const apply = (r: number, g: number, b: number) =>
      [0, 1, 2].map((row) => m[row * 5]! * r + m[row * 5 + 1]! * g + m[row * 5 + 2]! * b + m[row * 5 + 4]!);
    const white = apply(1, 1, 1).map((v) => Math.round(v * 255));
    expect(white).toEqual([0x0f, 0x14, 0x19]);
    const black = apply(0, 0, 0).map((v) => Math.round(v * 255));
    expect(black).toEqual([0xa9, 0xb6, 0xc3]);
  });

  it("creates people with initials, colours and Bermuda entity names", () => {
    expect(initialsFor("Juan")).toBe("J");
    expect(initialsFor("mary ann lee")).toBe("MA");
    expect(createPerson("Juan", 0)).toEqual({
      id: "juan",
      name: "Juan",
      initial: "J",
      color: "#4C9EFF",
      phoneAreaEntity: "sensor.juan_phone_area",
    });
    expect(createPerson("Sam", 1).color).toBe("#F2994A");
  });
});
