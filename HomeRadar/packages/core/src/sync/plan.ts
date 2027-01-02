import { sha256 } from "@noble/hashes/sha2.js";
import type { Point } from "../geometry/index";
import { MAX_IMAGE_SIDE_PX, MAX_ROOM_CORNERS } from "../plan/editor";
import type { Floor, FloorImage, RadarSensor, Room } from "../plan/types";
import { toBase64Url } from "../secure/encoding";

/**
 * The floor plan as the bridge keeps it, so every paired device draws the
 * same house. Pictures travel separately, named by their SHA-256, because a
 * phone's file path means nothing on the bridge or on another phone.
 */

export interface SharedFloorImage {
  /** SHA-256 of the file, base64url (43 characters). */
  hash: string;
  bytes: number;
  widthPx: number;
  heightPx: number;
  mmPerPx: number;
  calibrated: boolean;
}

export type SharedFloor = Omit<Floor, "image"> & { image?: SharedFloorImage };

export interface SharedPlan {
  /** Goes up by one on every save. A save based on an older revision is refused. */
  revision: number;
  /** Epoch ms. */
  updatedAt: number;
  /** Which paired device saved it, e.g. "Phone 1". */
  updatedBy: string;
  floors: SharedFloor[];
}

/** Limits a shared plan must stay within (the bridge refuses anything bigger). */
export const PLAN_LIMITS = {
  floors: 6,
  roomsPerFloor: 40,
  sensorsPerFloor: 24,
  nameLength: 60,
  idLength: 64,
  imageBytes: 15 * 1024 * 1024,
  /** Pictures are scaled to 3000 px on import; allow some slack for older ones. */
  imageSidePx: Math.max(MAX_IMAGE_SIDE_PX, 4096),
  floorSideMm: 1_000_000,
} as const;

/** Pictures travel in pieces of this size, small enough for one WebSocket message once encrypted. */
export const IMAGE_CHUNK_BYTES = 64 * 1024;

/** Picture formats the bridge keeps. */
export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ImageMime = (typeof IMAGE_MIME_TYPES)[number];

export function isImageMime(value: unknown): value is ImageMime {
  return typeof value === "string" && (IMAGE_MIME_TYPES as readonly string[]).includes(value);
}

/** True when the bytes start like the format they claim to be. */
export function imageMatchesMime(bytes: Uint8Array, mime: ImageMime): boolean {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  switch (mime) {
    case "image/jpeg":
      return starts(0xff, 0xd8, 0xff);
    case "image/png":
      return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/webp":
      return starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
}

/** The format of a picture from its first bytes, or null if it isn't one HomeRadar keeps. */
export function sniffImageMime(bytes: Uint8Array): ImageMime | null {
  return IMAGE_MIME_TYPES.find((mime) => imageMatchesMime(bytes, mime)) ?? null;
}

export function imageHash(bytes: Uint8Array): string {
  return toBase64Url(sha256(bytes));
}

export function chunkBytes(bytes: Uint8Array, size = IMAGE_CHUNK_BYTES): Uint8Array[] {
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, Math.min(bytes.length, i + size)));
  return chunks.length > 0 ? chunks : [new Uint8Array(0)];
}

/** True when a plan has anything worth keeping: a picture, a drawn floor, rooms or radars. */
export function planHasContent(floors: ReadonlyArray<Floor | SharedFloor>): boolean {
  return floors.some((f) => Boolean(f.image) || Boolean(f.drawn) || f.rooms.length > 0 || f.sensors.length > 0);
}

/** The phone's floors without file paths. Null if a picture hasn't been fingerprinted yet. */
export function toSharedFloors(floors: readonly Floor[]): SharedFloor[] | null {
  const out: SharedFloor[] = [];
  for (const floor of floors) {
    const { image, drawn, ...base } = floor;
    const rest: SharedFloor = drawn ? { ...base, drawn: true } : base;
    if (!image) {
      out.push(rest);
      continue;
    }
    if (!image.hash || image.bytes === undefined) return null;
    out.push({
      ...rest,
      image: {
        hash: image.hash,
        bytes: image.bytes,
        widthPx: image.widthPx,
        heightPx: image.heightPx,
        mmPerPx: image.mmPerPx,
        calibrated: image.calibrated,
      },
    });
  }
  return out;
}

/** Shared floors back into the phone's form, with each picture's local file. */
export function fromSharedFloors(floors: readonly SharedFloor[], uriForHash: (hash: string) => string): Floor[] {
  return floors.map((floor) => {
    const { image, ...rest } = floor;
    if (!image) return rest;
    const local: FloorImage = { ...image, uri: uriForHash(image.hash) };
    return { ...rest, image: local };
  });
}

/** Every picture a plan uses. */
export function planImageHashes(floors: ReadonlyArray<SharedFloor>): string[] {
  return [...new Set(floors.flatMap((f) => (f.image ? [f.image.hash] : [])))];
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Same rooms, radars, sizes and pictures (file paths aside). */
export function sameSharedFloors(a: readonly SharedFloor[], b: readonly SharedFloor[]): boolean {
  return canonical(a) === canonical(b);
}

// --- Validation of plans received over the network ---------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= PLAN_LIMITS.idLength && /^[A-Za-z0-9_.:-]+$/.test(v);
const isName = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length <= PLAN_LIMITS.nameLength;
export const isImageHash = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

function parsePoint(v: unknown, widthMm: number, heightMm: number): Point | null {
  if (!isObject(v) || !isFiniteNumber(v.x) || !isFiniteNumber(v.y)) return null;
  if (v.x < -1 || v.y < -1 || v.x > widthMm + 1 || v.y > heightMm + 1) return null;
  return { x: v.x, y: v.y };
}

function parseRoom(v: unknown, widthMm: number, heightMm: number): Room | null {
  if (!isObject(v) || !isId(v.id) || !isName(v.name) || !Array.isArray(v.polygon)) return null;
  if (v.polygon.length < 3 || v.polygon.length > MAX_ROOM_CORNERS) return null;
  const polygon: Point[] = [];
  for (const p of v.polygon) {
    const point = parsePoint(p, widthMm, heightMm);
    if (!point) return null;
    polygon.push(point);
  }
  const room: Room = { id: v.id, name: v.name, polygon };
  if (v.haAreaId !== undefined) {
    if (!isId(v.haAreaId)) return null;
    room.haAreaId = v.haAreaId;
  }
  return room;
}

function parseSensor(v: unknown, widthMm: number, heightMm: number): RadarSensor | null {
  if (!isObject(v) || !isId(v.id) || !isId(v.roomId) || typeof v.flipX !== "boolean") return null;
  if (typeof v.entityPrefix !== "string" || !/^sensor\.[a-z0-9_]{1,80}$/.test(v.entityPrefix)) return null;
  if (!isObject(v.pose) || !isFiniteNumber(v.pose.rotationDeg)) return null;
  const at = parsePoint(v.pose, widthMm, heightMm);
  if (!at) return null;
  if (!isFiniteNumber(v.rangeMm) || v.rangeMm <= 0 || v.rangeMm > 20_000) return null;
  if (!isFiniteNumber(v.fovDeg) || v.fovDeg <= 0 || v.fovDeg > 180) return null;
  return {
    id: v.id,
    roomId: v.roomId,
    entityPrefix: v.entityPrefix,
    pose: { x: at.x, y: at.y, rotationDeg: v.pose.rotationDeg },
    flipX: v.flipX,
    rangeMm: v.rangeMm,
    fovDeg: v.fovDeg,
  };
}

function parseImage(v: unknown): SharedFloorImage | null {
  if (!isObject(v) || !isImageHash(v.hash) || typeof v.calibrated !== "boolean") return null;
  const intIn = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;
  if (!intIn(v.bytes, PLAN_LIMITS.imageBytes) || !intIn(v.widthPx, PLAN_LIMITS.imageSidePx) || !intIn(v.heightPx, PLAN_LIMITS.imageSidePx)) {
    return null;
  }
  if (!isFiniteNumber(v.mmPerPx) || v.mmPerPx <= 0 || v.mmPerPx > 1000) return null;
  return { hash: v.hash, bytes: v.bytes, widthPx: v.widthPx, heightPx: v.heightPx, mmPerPx: v.mmPerPx, calibrated: v.calibrated };
}

function parseFloor(v: unknown): SharedFloor | null {
  if (!isObject(v) || !isId(v.id) || !isName(v.name) || !Number.isInteger(v.level)) return null;
  if (!isFiniteNumber(v.widthMm) || !isFiniteNumber(v.heightMm)) return null;
  if (v.widthMm <= 0 || v.heightMm <= 0 || v.widthMm > PLAN_LIMITS.floorSideMm || v.heightMm > PLAN_LIMITS.floorSideMm) return null;
  if (!Array.isArray(v.rooms) || v.rooms.length > PLAN_LIMITS.roomsPerFloor) return null;
  if (!Array.isArray(v.sensors) || v.sensors.length > PLAN_LIMITS.sensorsPerFloor) return null;
  const rooms: Room[] = [];
  for (const r of v.rooms) {
    const room = parseRoom(r, v.widthMm, v.heightMm);
    if (!room || rooms.some((x) => x.id === room.id)) return null;
    rooms.push(room);
  }
  const sensors: RadarSensor[] = [];
  for (const s of v.sensors) {
    const sensor = parseSensor(s, v.widthMm, v.heightMm);
    if (!sensor || sensors.some((x) => x.id === sensor.id)) return null;
    if (!rooms.some((r) => r.id === sensor.roomId)) return null;
    sensors.push(sensor);
  }
  const floor: SharedFloor = { id: v.id, name: v.name, level: v.level as number, widthMm: v.widthMm, heightMm: v.heightMm, rooms, sensors };
  if (v.drawn !== undefined) {
    if (typeof v.drawn !== "boolean") return null;
    if (v.drawn) floor.drawn = true;
  }
  if (v.image !== undefined) {
    const image = parseImage(v.image);
    if (!image) return null;
    floor.image = image;
  }
  return floor;
}

/** Checks floors received from the network; null if anything is malformed or over the limits. */
export function parseSharedFloors(value: unknown): SharedFloor[] | null {
  if (!Array.isArray(value) || value.length > PLAN_LIMITS.floors) return null;
  const floors: SharedFloor[] = [];
  for (const f of value) {
    const floor = parseFloor(f);
    if (!floor || floors.some((x) => x.id === floor.id)) return null;
    floors.push(floor);
  }
  return floors;
}

export function parseSharedPlan(value: unknown): SharedPlan | null {
  if (!isObject(value) || !Number.isInteger(value.revision) || (value.revision as number) < 1) return null;
  if (!isFiniteNumber(value.updatedAt) || typeof value.updatedBy !== "string" || value.updatedBy.length > 80) return null;
  const floors = parseSharedFloors(value.floors);
  if (!floors) return null;
  return { revision: value.revision as number, updatedAt: value.updatedAt, updatedBy: value.updatedBy, floors };
}
