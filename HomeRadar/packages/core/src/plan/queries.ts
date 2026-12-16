import { distance, pointInPolygon, polygonCentroid, type Point } from "../geometry/index";
import type { Floor, HomeConfig, Room } from "./types";

export function findFloor(config: HomeConfig, floorId: string): Floor | undefined {
  return config.floors.find((f) => f.id === floorId);
}

export function findRoom(floor: Floor, roomId: string | null | undefined): Room | undefined {
  if (!roomId) return undefined;
  return floor.rooms.find((r) => r.id === roomId);
}

export function roomCentre(room: Room): Point {
  return polygonCentroid(room.polygon);
}

/** The room containing a point, or undefined when the point is outside every room. */
export function roomAt(floor: Floor, p: Point): Room | undefined {
  return floor.rooms.find((room) => pointInPolygon(p, room.polygon));
}

/** The room containing a point, else the room whose centre is nearest. */
export function nearestRoom(floor: Floor, p: Point): Room | undefined {
  const inside = roomAt(floor, p);
  if (inside) return inside;
  let best: Room | undefined;
  let bestDistance = Infinity;
  for (const room of floor.rooms) {
    const d = distance(p, roomCentre(room));
    if (d < bestDistance) {
      best = room;
      bestDistance = d;
    }
  }
  return best;
}

/** Floors sorted from the top storey down, the order a floor switcher reads best. */
export function floorsTopDown(config: HomeConfig): Floor[] {
  return [...config.floors].sort((a, b) => b.level - a.level);
}

/** A floor is drawable once it has an image or at least one room. */
export function floorHasPlan(floor: Floor): boolean {
  return Boolean(floor.image) || floor.rooms.length > 0;
}
