import {
  clamp,
  distance,
  isAxisAlignedRect,
  lerpPoint,
  polygonArea,
  polygonBounds,
  polygonIsSimple,
  polygonSignedArea,
  rectToPolygon,
  scale,
  translatePolygon,
  type Point,
  type Rect,
} from "../geometry/index";
import { areaMatchingRoomName } from "../home/presence";
import type { HaArea } from "../home/types";
import type { Floor, FloorImage, Room } from "./types";

/**
 * Pure helpers behind the floor plan editor. Every function returns a new
 * Floor and never mutates its input, so the UI can keep an undo stack later.
 */

/** Shorter calibration lines than this are too imprecise to trust. */
export const MIN_CALIBRATION_PX = 20;
/** Rooms smaller than this on either side are almost always a mis-drag (about 1 ft 8 in). */
export const MIN_ROOM_SIDE_MM = 500;
/** A room's outline can have this many corners at most. */
export const MAX_ROOM_CORNERS = 48;
/** Floors drawn without a picture can be this big at most on a side (about 330 ft). */
export const MAX_FLOOR_SIDE_MM = 100_000;
/** ...and this small at least (about 6 ft 7 in). */
export const MIN_FLOOR_SIDE_MM = 2_000;

const TOO_SMALL_MESSAGE = "That room is too small. Drag across the whole room.";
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
  | "room-not-simple"
  | "too-few-corners"
  | "too-many-corners"
  | "floor-size-invalid"
  | "floor-too-small"
  | "no-room"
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
    throw new PlanEditError("calibration-length-invalid", "Enter the wall's length.");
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
  const { drawn: _drawn, ...rest } = floor;
  return {
    ...rest,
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
    throw new PlanEditError("room-too-small", TOO_SMALL_MESSAGE);
  }
  const trimmed = name.trim() || suggestRoomName(floor);
  const room: Room = {
    id: uniqueId(slugify(trimmed), floor.rooms.map((r) => r.id)),
    name: trimmed,
    polygon: rectToPolygon(clipped),
  };
  return { floor: { ...floor, rooms: [...floor.rooms, room] }, room };
}

/**
 * Renames a room. A room that was only matched to a Home Assistant area by
 * its name gets linked to that area first, so renaming "Bedroom" to "Main
 * bedroom" doesn't stop people showing up in it. Pass the bridge's areas.
 */
export function renameRoom(floor: Floor, roomId: string, name: string, areas: readonly HaArea[] = []): Floor {
  const trimmed = name.trim();
  if (!trimmed) return floor;
  return {
    ...floor,
    rooms: floor.rooms.map((r) => {
      if (r.id !== roomId) return r;
      const matched = r.haAreaId ? undefined : areaMatchingRoomName(r, [...areas]);
      return matched ? { ...r, name: trimmed, haAreaId: matched.id } : { ...r, name: trimmed };
    }),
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

// --- Milestone 3: rooms of any shape, floors drawn without a picture ---------

/**
 * Starts (or keeps) a floor drawn on a measured grid, without a picture.
 * Rooms already on the floor stay where they are.
 */
export function startDrawnFloor(floor: Floor, widthMm: number, heightMm: number): Floor {
  checkFloorSize(widthMm, heightMm);
  const { image: _image, ...rest } = floor;
  const next: Floor = { ...rest, drawn: true, widthMm, heightMm };
  checkFloorHoldsEverything(next);
  return next;
}

/** Changes the size of a floor drawn without a picture. Rooms and radars must still fit. */
export function resizeDrawnFloor(floor: Floor, widthMm: number, heightMm: number): Floor {
  if (floor.image) throw new PlanEditError("floor-size-invalid", "This floor's size comes from its picture.");
  return startDrawnFloor(floor, widthMm, heightMm);
}

function checkFloorSize(widthMm: number, heightMm: number): void {
  const ok = (v: number) => Number.isFinite(v) && v >= MIN_FLOOR_SIDE_MM && v <= MAX_FLOOR_SIDE_MM;
  if (!ok(widthMm) || !ok(heightMm)) {
    throw new PlanEditError("floor-size-invalid", "Enter a floor size between 7 ft and 330 ft (2 m and 100 m) on each side.");
  }
}

function checkFloorHoldsEverything(floor: Floor): void {
  const outside = (p: Point) => p.x < -1 || p.y < -1 || p.x > floor.widthMm + 1 || p.y > floor.heightMm + 1;
  if (floor.rooms.some((r) => r.polygon.some(outside)) || floor.sensors.some((s) => outside(s.pose))) {
    throw new PlanEditError("floor-too-small", "Some rooms would end up outside the floor. Make it bigger, or move them first.");
  }
}

/** Drops repeated corners (and a closing corner equal to the first) and makes the outline run clockwise. */
export function cleanPolygon(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const q = { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 };
    if (out.length === 0 || distance(out[out.length - 1]!, q) > 1) out.push(q);
  }
  while (out.length > 1 && distance(out[0]!, out[out.length - 1]!) <= 1) out.pop();
  return polygonSignedArea(out) < 0 ? out.reverse() : out;
}

function clampToFloor(p: Point, floor: Floor): Point {
  return { x: clamp(p.x, 0, floor.widthMm), y: clamp(p.y, 0, floor.heightMm) };
}

/** Throws a PlanEditError when an outline can't be a room on this floor; returns the cleaned outline. */
export function checkRoomPolygon(floor: Floor, points: readonly Point[]): Point[] {
  const polygon = cleanPolygon(points.map((p) => clampToFloor(p, floor)));
  if (polygon.length < 3) throw new PlanEditError("too-few-corners", "A room needs at least three corners.");
  if (polygon.length > MAX_ROOM_CORNERS) {
    throw new PlanEditError("too-many-corners", `A room can have up to ${MAX_ROOM_CORNERS} corners.`);
  }
  if (!polygonIsSimple(polygon)) {
    throw new PlanEditError("room-not-simple", "The room's walls cross each other. Move a corner so they don't.");
  }
  const b = polygonBounds(polygon);
  if (b.width < MIN_ROOM_SIDE_MM || b.height < MIN_ROOM_SIDE_MM || polygonArea(polygon) < MIN_ROOM_SIDE_MM * MIN_ROOM_SIDE_MM) {
    throw new PlanEditError("room-too-small", "That room is too small.");
  }
  return polygon;
}

export function addPolygonRoom(floor: Floor, points: readonly Point[], name: string): { floor: Floor; room: Room } {
  const polygon = checkRoomPolygon(floor, points);
  const trimmed = name.trim() || suggestRoomName(floor);
  const room: Room = {
    id: uniqueId(slugify(trimmed), floor.rooms.map((r) => r.id)),
    name: trimmed,
    polygon,
  };
  return { floor: { ...floor, rooms: [...floor.rooms, room] }, room };
}

function findRoomOrThrow(floor: Floor, roomId: string): Room {
  const room = floor.rooms.find((r) => r.id === roomId);
  if (!room) throw new PlanEditError("no-room", "That room isn't on this floor any more.");
  return room;
}

/** Replaces a room's outline after checking it. */
export function setRoomPolygon(floor: Floor, roomId: string, points: readonly Point[]): Floor {
  findRoomOrThrow(floor, roomId);
  const polygon = checkRoomPolygon(floor, points);
  return { ...floor, rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, polygon } : r)) };
}

export function moveRoomCorner(floor: Floor, roomId: string, index: number, to: Point): Floor {
  const room = findRoomOrThrow(floor, roomId);
  const polygon = room.polygon.map((p, i) => (i === index ? to : p));
  return setRoomPolygon(floor, roomId, polygon);
}

/** Adds a corner in the middle of edge `edgeIndex` (from corner edgeIndex to the next), or at `at`. */
export function insertRoomCorner(floor: Floor, roomId: string, edgeIndex: number, at?: Point): Floor {
  const room = findRoomOrThrow(floor, roomId);
  const a = room.polygon[edgeIndex]!;
  const b = room.polygon[(edgeIndex + 1) % room.polygon.length]!;
  const point = at ?? lerpPoint(a, b, 0.5);
  const polygon = [...room.polygon.slice(0, edgeIndex + 1), point, ...room.polygon.slice(edgeIndex + 1)];
  if (polygon.length > MAX_ROOM_CORNERS) {
    throw new PlanEditError("too-many-corners", `A room can have up to ${MAX_ROOM_CORNERS} corners.`);
  }
  // Not cleaned: the new corner sits on a straight wall until it is dragged.
  return { ...floor, rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, polygon } : r)) };
}

export function removeRoomCorner(floor: Floor, roomId: string, index: number): Floor {
  const room = findRoomOrThrow(floor, roomId);
  if (room.polygon.length <= 3) throw new PlanEditError("too-few-corners", "A room needs at least three corners.");
  return setRoomPolygon(
    floor,
    roomId,
    room.polygon.filter((_, i) => i !== index),
  );
}

/** Moves a whole room (and the radars in it), keeping it on the floor. */
export function moveRoom(floor: Floor, roomId: string, dx: number, dy: number): Floor {
  const room = findRoomOrThrow(floor, roomId);
  const b = polygonBounds(room.polygon);
  const mx = clamp(dx, -b.x, floor.widthMm - (b.x + b.width));
  const my = clamp(dy, -b.y, floor.heightMm - (b.y + b.height));
  if (mx === 0 && my === 0) return floor;
  return {
    ...floor,
    rooms: floor.rooms.map((r) => (r.id === roomId ? { ...r, polygon: translatePolygon(r.polygon, mx, my) } : r)),
    sensors: floor.sensors.map((s) =>
      s.roomId === roomId ? { ...s, pose: { ...s.pose, x: s.pose.x + mx, y: s.pose.y + my } } : s,
    ),
  };
}

/** True when a room is a plain rectangle whose width and depth can be typed in. */
export function isRectRoom(room: Room): boolean {
  return isAxisAlignedRect(room.polygon);
}

/** Sets a rectangular room's width and depth, keeping its top-left corner. */
export function setRectRoomSize(floor: Floor, roomId: string, widthMm: number, heightMm: number): Floor {
  const room = findRoomOrThrow(floor, roomId);
  if (!isRectRoom(room)) throw new PlanEditError("room-not-simple", "Only rectangular rooms have a width and depth.");
  if (!(widthMm >= MIN_ROOM_SIDE_MM) || !(heightMm >= MIN_ROOM_SIDE_MM)) {
    throw new PlanEditError("room-too-small", "That room is too small.");
  }
  const b = polygonBounds(room.polygon);
  if (b.x + widthMm > floor.widthMm + 1 || b.y + heightMm > floor.heightMm + 1) {
    throw new PlanEditError("room-outside-floor", "That's bigger than the space left on the floor.");
  }
  return setRoomPolygon(floor, roomId, rectToPolygon({ x: b.x, y: b.y, width: widthMm, height: heightMm }));
}
