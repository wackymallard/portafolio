import type { Floor } from "@homeradar/core";
import { floorMapHeight } from "@/map/FloorMap";

/**
 * Picks how many columns to lay the floors out in so the maps come out as big
 * as possible while every floor fits on screen at once.
 */
export function fitFloors(
  floors: Pick<Floor, "widthMm" | "heightMm">[],
  width: number,
  height: number,
  { gap, labelHeight }: { gap: number; labelHeight: number },
): { columns: number; mapWidth: number } {
  const n = floors.length;
  if (n === 0 || width <= 0) return { columns: 1, mapWidth: Math.max(0, width) };
  // Height of a map per pixel of width: the tallest floor decides.
  const ratio = Math.max(...floors.map((f) => floorMapHeight(f, 1000) / 1000));
  let best = { columns: 1, mapWidth: 0 };
  for (let columns = 1; columns <= n; columns++) {
    const rows = Math.ceil(n / columns);
    const byWidth = (width - gap * (columns - 1)) / columns;
    const byHeight = (height - rows * labelHeight - gap * (rows - 1)) / rows / ratio;
    const mapWidth = Math.floor(Math.min(byWidth, byHeight));
    if (mapWidth > best.mapWidth) best = { columns, mapWidth };
  }
  return best;
}
