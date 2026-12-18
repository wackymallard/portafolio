import { describe, expect, it } from "vitest";
import {
  defaultUnitsForLocale,
  formatLength,
  formatSize,
  MM_PER_FOOT,
  MM_PER_INCH,
  parseFeetInches,
  parseLength,
  toFeetInches,
} from "../units";

const ft = (feet: number, inches = 0) => feet * MM_PER_FOOT + inches * MM_PER_INCH;

describe("formatLength", () => {
  it("shows feet and inches, rounded to the inch", () => {
    expect(formatLength(ft(12, 4), "imperial")).toBe("12 ft 4 in");
    expect(formatLength(ft(12), "imperial")).toBe("12 ft");
    expect(formatLength(ft(0, 8), "imperial")).toBe("8 in");
    expect(formatLength(ft(11, 11.6), "imperial")).toBe("12 ft");
    expect(formatLength(ft(32, 9.7), "imperial", { round: "foot" })).toBe("33 ft");
    expect(formatLength(ft(12, 4), "imperial", { compact: true })).toBe("12′ 4″");
  });

  it("shows metres", () => {
    expect(formatLength(3600, "metric")).toBe("3.6 m");
    expect(formatLength(850, "metric")).toBe("0.85 m");
    expect(formatSize(3600, 4200, "metric")).toBe("3.6 m × 4.2 m");
  });
});

describe("parseLength", () => {
  it("reads feet and inches however they are typed", () => {
    for (const text of [`12' 4"`, "12 ft 4 in", "12ft4in", "12′ 4″", "12 4", "12 ft 4", "148 in", `148"`]) {
      expect(parseLength(text, "imperial"), text).toBeCloseTo(ft(12, 4), 3);
    }
    expect(parseLength("32.5", "imperial")).toBeCloseTo(ft(32, 6), 3);
    expect(parseLength("32'", "imperial")).toBeCloseTo(ft(32), 3);
  });

  it("reads metres, and metric units in either system", () => {
    expect(parseLength("3.6", "metric")).toBeCloseTo(3600);
    expect(parseLength("3,6 m", "metric")).toBeCloseTo(3600);
    expect(parseLength("360 cm", "imperial")).toBeCloseTo(3600);
    expect(parseLength("12 ft", "metric")).toBeCloseTo(ft(12));
  });

  it("returns NaN for nonsense", () => {
    expect(parseLength("", "imperial")).toBeNaN();
    expect(parseLength("twelve", "imperial")).toBeNaN();
    expect(parseLength("12 4", "metric")).toBeNaN();
  });

  it("reads two boxes of feet and inches", () => {
    expect(parseFeetInches("32", "10")).toBeCloseTo(ft(32, 10));
    expect(parseFeetInches("", "8")).toBeCloseTo(ft(0, 8));
    expect(parseFeetInches("", "")).toBeNaN();
    expect(parseFeetInches("3x", "")).toBeNaN();
    expect(toFeetInches(ft(32, 10))).toEqual({ feet: 32, inches: 10 });
  });
});

describe("defaultUnitsForLocale", () => {
  it("picks feet in the US", () => {
    expect(defaultUnitsForLocale("en-US")).toBe("imperial");
    expect(defaultUnitsForLocale("es_US")).toBe("imperial");
    expect(defaultUnitsForLocale("zh-Hans-US")).toBe("imperial");
    expect(defaultUnitsForLocale("en-GB")).toBe("metric");
    expect(defaultUnitsForLocale("es-MX")).toBe("metric");
    expect(defaultUnitsForLocale(undefined)).toBe("metric");
  });
});
