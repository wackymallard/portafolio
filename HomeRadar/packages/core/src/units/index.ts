/**
 * Lengths as people read and type them. Everything is stored in millimetres;
 * these helpers only change how numbers are shown and parsed.
 */

export type UnitSystem = "imperial" | "metric";

export const MM_PER_INCH = 25.4;
export const MM_PER_FOOT = 304.8;

/** Regions that measure houses in feet and inches. */
const IMPERIAL_REGIONS = new Set(["US", "LR", "MM"]);

/** Feet for "en-US" and friends, metres everywhere else. */
export function defaultUnitsForLocale(locale: string | undefined | null): UnitSystem {
  const region = (locale ?? "")
    .split(/[-_]/)
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part));
  return region && IMPERIAL_REGIONS.has(region.toUpperCase()) ? "imperial" : "metric";
}

export interface FormatLengthOptions {
  /** Imperial: round to the nearest inch (default) or foot. */
  round?: "inch" | "foot";
  /** Metric: digits after the decimal point. Default 1 (2 under a metre). */
  digits?: number;
  /** Short form for labels on the plan: 12′ 4″ instead of 12 ft 4 in. */
  compact?: boolean;
}

/** 3657.6 → "12 ft" (imperial) or "3.7 m" (metric). */
export function formatLength(mm: number, units: UnitSystem, options: FormatLengthOptions = {}): string {
  if (!Number.isFinite(mm)) return "–";
  const sign = mm < 0 ? "−" : "";
  const abs = Math.abs(mm);
  if (units === "metric") {
    const digits = options.digits ?? (abs < 1000 ? 2 : 1);
    return `${sign}${(abs / 1000).toFixed(digits)} m`;
  }
  const compact = options.compact ?? false;
  const ft = compact ? "′" : " ft";
  const inch = compact ? "″" : " in";
  if (options.round === "foot") return `${sign}${Math.round(abs / MM_PER_FOOT)}${ft}`;
  const totalInches = Math.round(abs / MM_PER_INCH);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  if (feet === 0) return `${sign}${inches}${inch}`;
  if (inches === 0) return `${sign}${feet}${ft}`;
  return `${sign}${feet}${ft} ${inches}${inch}`;
}

/** "12 ft × 10 ft 6 in" */
export function formatSize(widthMm: number, heightMm: number, units: UnitSystem, options?: FormatLengthOptions): string {
  return `${formatLength(widthMm, units, options)} × ${formatLength(heightMm, units, options)}`;
}

/** Feet and inches from two separate boxes; either may be blank. NaN if neither holds a number. */
export function parseFeetInches(feet: string, inches: string): number {
  const f = feet.trim().replace(",", ".");
  const i = inches.trim().replace(",", ".");
  const number = /^\d+(\.\d+)?$/;
  if (!f && !i) return Number.NaN;
  if ((f && !number.test(f)) || (i && !number.test(i))) return Number.NaN;
  return (f ? Number(f) : 0) * MM_PER_FOOT + (i ? Number(i) : 0) * MM_PER_INCH;
}

/** Splits a length into whole feet and inches (rounded to the inch) for two input boxes. */
export function toFeetInches(mm: number): { feet: number; inches: number } {
  const totalInches = Math.round(Math.max(0, mm) / MM_PER_INCH);
  return { feet: Math.floor(totalInches / 12), inches: totalInches % 12 };
}

const NUM = String.raw`(\d+(?:\.\d+)?)`;
const FEET = String.raw`(?:'|ft|feet|foot)`;
const INCHES = String.raw`(?:"|in|inch|inches)`;

/**
 * Reads a typed length into millimetres. Understands 12' 4", 12 ft 4 in,
 * 12ft4in, 4", 3.6 m, 360 cm and 3600 mm in either unit system. A bare number
 * means feet (imperial) or metres (metric); "12 4" means 12 ft 4 in in
 * imperial. Returns NaN when it can't make sense of the text.
 */
export function parseLength(input: string, units: UnitSystem): number {
  const text = input
    .trim()
    .toLowerCase()
    .replace(/[′’‘`]/g, "'")
    .replace(/[″“”]|''/g, '"')
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\s+/g, " ");
  if (!text) return Number.NaN;

  const metric = new RegExp(`^${NUM} ?(m|cm|mm)$`).exec(text);
  if (metric) {
    const value = Number(metric[1]);
    return metric[2] === "m" ? value * 1000 : metric[2] === "cm" ? value * 10 : value;
  }

  const imperial = new RegExp(`^(?:${NUM} ?${FEET})? ?(?:${NUM} ?${INCHES})?$`).exec(text);
  if (imperial && (imperial[1] !== undefined || imperial[2] !== undefined)) {
    return (imperial[1] ? Number(imperial[1]) * MM_PER_FOOT : 0) + (imperial[2] ? Number(imperial[2]) * MM_PER_INCH : 0);
  }

  // 12 ft 4 (inches left implied)
  const feetThenNumber = new RegExp(`^${NUM} ?${FEET} ?${NUM}$`).exec(text);
  if (feetThenNumber) return Number(feetThenNumber[1]) * MM_PER_FOOT + Number(feetThenNumber[2]) * MM_PER_INCH;

  if (units === "imperial") {
    const pair = new RegExp(`^${NUM} ${NUM}$`).exec(text);
    if (pair) return Number(pair[1]) * MM_PER_FOOT + Number(pair[2]) * MM_PER_INCH;
  }

  const bare = new RegExp(`^${NUM}$`).exec(text);
  if (bare) return Number(bare[1]) * (units === "imperial" ? MM_PER_FOOT : 1000);
  return Number.NaN;
}

/** Corners and room sizes snap to this step while drawing: 6 in, or 10 cm. */
export function snapStepMm(units: UnitSystem): number {
  return units === "imperial" ? MM_PER_FOOT / 2 : 100;
}

/** Grid lines for plans drawn without a picture: every foot, bold every 5 ft (or 0.5 m and 2.5 m). */
export function gridStepsMm(units: UnitSystem): { minor: number; major: number } {
  return units === "imperial" ? { minor: MM_PER_FOOT, major: 5 * MM_PER_FOOT } : { minor: 500, major: 2500 };
}

/** A sensible starting size for a floor drawn from scratch: 40 × 30 ft, or 12 × 9 m. */
export function defaultDrawnFloorSizeMm(units: UnitSystem): { widthMm: number; heightMm: number } {
  return units === "imperial"
    ? { widthMm: 40 * MM_PER_FOOT, heightMm: 30 * MM_PER_FOOT }
    : { widthMm: 12_000, heightMm: 9_000 };
}

/** "Wall length in feet" / "in metres", for labels and screen readers. */
export function unitName(units: UnitSystem): string {
  return units === "imperial" ? "feet and inches" : "metres";
}
