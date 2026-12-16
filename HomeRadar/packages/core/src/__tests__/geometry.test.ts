import { describe, expect, it } from "vitest";
import {
  insetRect,
  pointInPolygon,
  polygonArea,
  polygonBounds,
  polygonCentroid,
  rectFromCorners,
  rectToPolygon,
} from "../geometry";

describe("geometry", () => {
  const square = rectToPolygon({ x: 1000, y: 2000, width: 4000, height: 3000 });

  it("finds the centre and area of a rectangle", () => {
    expect(polygonCentroid(square)).toEqual({ x: 3000, y: 3500 });
    expect(polygonArea(square)).toBe(12_000_000);
  });

  it("finds the centroid of an L-shaped room", () => {
    const l = [
      { x: 0, y: 0 },
      { x: 2000, y: 0 },
      { x: 2000, y: 1000 },
      { x: 1000, y: 1000 },
      { x: 1000, y: 2000 },
      { x: 0, y: 2000 },
    ];
    const c = polygonCentroid(l);
    expect(c.x).toBeCloseTo(833.33, 1);
    expect(c.y).toBeCloseTo(833.33, 1);
    expect(pointInPolygon({ x: 1500, y: 1500 }, l)).toBe(false);
    expect(pointInPolygon({ x: 500, y: 1500 }, l)).toBe(true);
  });

  it("tests points against a polygon", () => {
    expect(pointInPolygon({ x: 3000, y: 3000 }, square)).toBe(true);
    expect(pointInPolygon({ x: 999, y: 3000 }, square)).toBe(false);
    expect(pointInPolygon({ x: 3000, y: 5001 }, square)).toBe(false);
  });

  it("builds a rectangle from corners dragged in any direction", () => {
    expect(rectFromCorners({ x: 500, y: 900 }, { x: 100, y: 200 })).toEqual({
      x: 100,
      y: 200,
      width: 400,
      height: 700,
    });
  });

  it("measures bounds and insets without going negative", () => {
    expect(polygonBounds(square)).toEqual({ x: 1000, y: 2000, width: 4000, height: 3000 });
    expect(insetRect({ x: 0, y: 0, width: 600, height: 4000 }, 450)).toEqual({
      x: 300,
      y: 450,
      width: 0,
      height: 3100,
    });
  });
});
