import { addLocalDays } from "@homeradar/core";

/** "8:05 AM" (or "08:05" where the phone uses a 24-hour clock). */
export function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** "8:05 – 9:30 AM" style range; both ends in full so it reads the same everywhere. */
export function formatClockRange(from: number, until: number): string {
  return `${formatClock(from)} – ${formatClock(until)}`;
}

/** "Today", "Yesterday", or "Mon, Dec 14". */
export function formatDayName(dayStart: number, todayStart: number): string {
  if (dayStart === todayStart) return "Today";
  if (dayStart === addLocalDays(todayStart, -1)) return "Yesterday";
  return new Date(dayStart).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}

/** "Friday, December 18". */
export function formatLongDate(dayStart: number): string {
  return new Date(dayStart).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
}
