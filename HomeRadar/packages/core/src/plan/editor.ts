import {
  clamp,
  distance,
  polygonBounds,
  rectToPolygon,
  scale,
  type Point,
  type Rect,
} from "../geometry/index";
import type { Floor, FloorImage, Room } from "./types";

/**
 * Pure helpers behind the floor plan editor. Every function returns a new
 * Floor and never mutates its input, so the UI can keep an undo stack later.
 */

/** Shorter calibration lines than this are too imprecise to trust. */
export const MIN_CALIBRATION_PX = 20;
/** Rooms smaller than this on either side are almost always a mis-drag. */
export const MIN_ROOM_SIDE_MM = 500;
/** Images are scaled down to this many pixels on the long side on import. */
export const MAX_IMAGE_SIDE_PX = 3000;

export const ROOM_NAME_SUGGESTIONS = [
  "Living room",
  "Kitchen",
  "Dining room",
  "Hallway",
  "Office",
  "Bedroom",
  "Bathroom",
  "Laundry",
  "Entry",
  "Garage",
] as const;

export type PlanEditErrorCode =
  | "calibration-too-short"
  | "calibration-length-invalid"
  | "room-too-small"
  | "room-outside-floor"
  | "no-image";

export class PlanEditError extends Error {
  constructor(
    readonly code: PlanEditErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PlanEditError";
  }
}

export function createEmptyFloor(id: string, name: string, level: number): Floor {
  return { id, name, level, widthMm: 10_000, heightMm: 8_000, rooms: [], sensors: [] };
}

/**
 * Millimetres per image pixel from a line drawn along a wall of known length.
 * `a` and `b` are in image pixels.
 */
export function calibrateScale(a: Point, b: Point, lengthMm: number): number {
  const px = distance(a, b);
  if (px < MIN_CALIBRATION_PX) {
    throw new PlanEditError(
      "calibration-too-short",
      "Drag the two pins further apart, onto the two ends of the wall.",
    );
  }
  if (!Number.isFinite(lengthMm) || lengthMm <= 0) {
    throw new PlanEditError("calibration-length-invalid", "Enter the wall's length in metres.");
  }
  return lengthMm / px;
}

/** Parses "3.6", "3,6" or "3.6 m" into millimetres. Returns NaN when it can't. */
export function parseMetres(input: string): number {
  const cleaned = input.trim().replace(",", ".").replace(/\s*m$/i, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  return Math.round(Number(cleaned) * 1000);
}

export function formatMetres(mm: number, digits = 1): string {
  return `${(mm / 1000).toFixed(digits)} m`;
}

/**
 * A starting scale for a freshly uploaded image, before calibration: assume
 * the image's long side spans 15 m, a typical house.
 */
export function guessMmPerPx(widthPx: number, heightPx: number): number {
  return 15_000 / Math.max(widthPx, heightPx, 1);
}

/**
 * Puts a new image under a floor. The floor's size follows the image.
 * Pass `calibrated: false` when the scale is only a guess.
 */
export function setFloorImage(
  floor: Floor,
  image: Omit<FloorImage, "mmPerPx" | "calibrated">,
  mmPerPx: number,
  calibrated = true,
): Floor {
  return {
    ...floor,
    image: { ...image, mmPerPx, calibrated },
    widthMm: image.widthPx * mmPerPx,
    heightMm: image.heightPx * mmPerPx,
  };
}

/**
 * Changes a floor's calibration. Rooms and sensors are scaled with it, so they
 * stay over the same part of the image.
 */
export function rescaleFloor(floor: Floor, mmPerPx: number): Floor {
  if (!floor.image) {
    throw new PlanEditError("no-image", "This floor has no image to calibrate.");
  }
  const k = mmPerPx / floor.image.mmPerPx;
  return {
    ...floor,
    image: { ...floor.image, mmPerPx, calibrated: true },
    widthMm: floor.image.widthPx * mmPerPx,
    heightMm: floor.image.heightPx * mmPerPx,
    rooms: floor.rooms.map((room) => ({
      ...room,
      polygon: room.polygon.map((p) => scale(p, k)),
    })),
    sensors: floor.sensors.map((s) => ({
      ...s,
      pose: { ...s.pose, x: s.pose.x * k, y: s.pose.y * k },
      rangeMm: s.rangeMm,
    })),
  };
}

export function imagePxToMm(p: Point, image: FloorImage): Point {
  return scale(p, image.mmPerPx);
}

export function mmToImagePx(p: Point, image: FloorImage): Point {
  return scale(p, 1 / image.mmPerPx);
}

export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "room";
}

export function uniqueId(base: string, existing: Iterable<string>): string {
  const taken = new Set(existing);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The first suggested name not used on this floor, else "Room N". */
export function suggestRoomName(floor: Floor): string {
  const used = new Set(floor.rooms.map((r) => r.name.toLowerCase()));
  const free = ROOM_NAME_SUGGESTIONS.find((name) => !used.has(name.toLowerCase()));
  if (free) return free;
  for (let n = floor.rooms.length + 1; ; n++) {
    const name = `Room ${n}`;
    if (!used.has(name.toLowerCase())) return name;
  }
}

/** Clips a rectangle to the floor. Returns null when nothing is left. */
export function clipRectToFloor(rect: Rect, floor: Floor): Rect | null {
  const x1 = clamp(rect.x, 0, floor.widthMm);
  const y1 = clamp(rect.y, 0, floor.heightMm);
  const x2 = clamp(rect.x + rect.width, 0, floor.widthMm);
  const y2 = clamp(rect.y + rect.height, 0, floor.heightMm);
  if (x2 <= x1 || y2 <= y1) return null;
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function addRectRoom(floor: Floor, rect: Rect, name: string): { floor: Floor; room: Room } {
  const clipped = clipRectToFloor(rect, floor);
  if (!clipped) {
    throw new PlanEditError("room-outside-floor", "Draw the room on top of the plan.");
  }
  if (clipped.width < MIN_ROOM_SIDE_MM || clipped.height < MIN_ROOM_SIDE_MM) {
    throw new PlanEditError(
      "room-too-small",
      `Rooms need to be at least ${formatMetres(MIN_ROOM_SIDE_MM)} on each side.`,
    );
  }
  const trimmed = name.trim() || suggestRoomName(floor);
  const room: Room = {
    id: uniqueId(slugify(trimmed), floor.rooms.map((r) => r.id)),
    name: trimmed,
    polygon: rectToPolygon(clipped),
  };
  return { floor: { ...floor, rooms: [...floor.rooms, room] }, room };
}

export function renameRoom(floor: Floor, roomId: string, name: string): Floor {
  const trimmed = name.trim();
  if (!trimmed) return floor;
  return {
    ...floor,
    rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, name: trimmed } : r)),
  };
}

/**
 * Links a room to a Home Assistant area, or clears the link (null). An area
 * belongs to one room at most, so linking it here unlinks it elsewhere on
 * this floor.
 */
export function linkRoomToArea(floor: Floor, roomId: string, areaId: string | null): Floor {
  return {
    ...floor,
    rooms: floor.rooms.map((r) => {
      if (r.id === roomId) {
        if (areaId === null) {
          const { haAreaId: _removed, ...rest } = r;
          return rest;
        }
        return { ...r, haAreaId: areaId };
      }
      if (areaId !== null && r.haAreaId === areaId) {
        const { haAreaId: _removed, ...rest } = r;
        return rest;
      }
      return r;
    }),
  };
}

/** Removes a room and any radar placed in it. */
export function removeRoom(floor: Floor, roomId: string): Floor {
  return {
    ...floor,
    rooms: floor.rooms.filter((r) => r.id !== roomId),
    sensors: floor.sensors.filter((s) => s.roomId !== roomId),
  };
}

export function roomBounds(room: Room): Rect {
  return polygonBounds(room.polygon);
}
