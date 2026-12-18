/**
 * Words for the store's ISO 8601 periods: "P1M" → "month", "P3M" → "3 months",
 * "P1Y" → "year", "P7D" → "week". Null for anything else.
 */
export function periodWords(iso: string | null | undefined): string | null {
  const match = /^P(\d+)([DWMY])$/.exec(iso ?? "");
  if (!match) return null;
  let count = Number(match[1]);
  let unit = { D: "day", W: "week", M: "month", Y: "year" }[match[2] as "D" | "W" | "M" | "Y"];
  if (unit === "day" && count % 7 === 0) {
    count /= 7;
    unit = "week";
  }
  if (unit === "month" && count % 12 === 0) {
    count /= 12;
    unit = "year";
  }
  return count === 1 ? unit : `${count} ${unit}s`;
}

/** "a 1 week free trial" style text for an introductory price. */
export function introWords(intro: { price: number; priceString: string; period: string; cycles: number } | null | undefined): string | null {
  const match = /^P(\d+)([DWMY])$/.exec(intro?.period ?? "");
  if (!intro || !match) return null;
  const words = periodWords(`P${Number(match[1]) * Math.max(1, intro.cycles)}${match[2]}`);
  if (!words) return null;
  const length = /^\d/.test(words) ? words : `1 ${words}`;
  return intro.price === 0 ? `${length} free` : `${intro.priceString} for the first ${length}`;
}

/** Which plan a package is for, from its names: "plus_monthly", "homeradar.pro.annual"… */
export function tierFromNames(...names: string[]): "plus" | "pro" | null {
  const words = new Set(names.join(" ").toLowerCase().split(/[^a-z0-9]+/));
  if (words.has("pro")) return "pro";
  if (words.has("plus")) return "plus";
  return null;
}
