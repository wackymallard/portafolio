import { Directory, File, Paths } from "expo-file-system";
import { imageHash, sniffImageMime, type Floor, type ImageMime } from "@homeradar/core";
import type { ImageFile, PickedImage, StoredImage, StoredPlan } from "./types";

/**
 * Floor plans live in the app's documents folder: plan.json plus the
 * pictures, each named by its SHA-256 fingerprint (images/<hash>.png) so the
 * bridge and other phones can tell which picture is which. Nothing goes to
 * the internet; with a bridge paired, the plan is shared with it (see
 * PlanSync). iOS moves the app's container when the app is updated, so paths
 * are stored relative ("doc:images/…") and resolved again on every load.
 */

const DOC_PREFIX = "doc:";
const EXTENSION: Record<ImageMime, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

function folder(): Directory {
  const dir = new Directory(Paths.document, "homeradar");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function imageFolder(): Directory {
  const dir = new Directory(folder(), "images");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function toStored(uri: string): string {
  const dir = folder();
  return uri.startsWith(dir.uri) ? DOC_PREFIX + uri.slice(dir.uri.length).replace(/^\//, "") : uri;
}

function fromStored(uri: string): string {
  return uri.startsWith(DOC_PREFIX) ? new File(folder(), ...uri.slice(DOC_PREFIX.length).split("/")).uri : uri;
}

function mapImages(floors: Floor[], map: (uri: string) => string): Floor[] {
  return floors.map((floor) => (floor.image ? { ...floor, image: { ...floor.image, uri: map(floor.image.uri) } } : floor));
}

export async function loadPlan(): Promise<StoredPlan | null> {
  const file = new File(folder(), "plan.json");
  if (!file.exists) return null;
  try {
    const plan = JSON.parse(await file.text()) as StoredPlan;
    if (plan.version !== 1 || !Array.isArray(plan.floors)) return null;
    return { ...plan, floors: mapImages(plan.floors, fromStored) };
  } catch {
    return null;
  }
}

export async function savePlan(plan: StoredPlan): Promise<void> {
  const file = new File(folder(), "plan.json");
  const stored: StoredPlan = { ...plan, floors: mapImages(plan.floors, toStored) };
  if (!file.exists) file.create();
  await file.write(JSON.stringify(stored));
}

function imageFile(hash: string): File | null {
  for (const ext of Object.values(EXTENSION)) {
    const file = new File(imageFolder(), `${hash}.${ext}`);
    if (file.exists) return file;
  }
  return null;
}

/** Saves picture bytes under their fingerprint (once). */
export async function writeImageByHash(hash: string, mime: ImageMime, bytes: Uint8Array): Promise<string> {
  const existing = imageFile(hash);
  if (existing) return existing.uri;
  const file = new File(imageFolder(), `${hash}.${EXTENSION[mime]}`);
  file.create({ overwrite: true });
  await file.write(bytes);
  return file.uri;
}

export async function readImageByHash(hash: string): Promise<ImageFile | null> {
  const file = imageFile(hash);
  if (!file) return null;
  const bytes = await file.bytes();
  const mime = sniffImageMime(bytes);
  return mime ? { bytes, mime } : null;
}

export async function imageUriByHash(hash: string): Promise<string | null> {
  return imageFile(hash)?.uri ?? null;
}

async function storeBytes(bytes: Uint8Array): Promise<StoredImage> {
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error("Not a PNG, JPEG or WebP picture");
  const hash = imageHash(bytes);
  return { uri: await writeImageByHash(hash, mime, bytes), hash, bytes: bytes.length };
}

/** Saves a picked (already resized) picture. */
export async function storePickedImage(image: PickedImage): Promise<StoredImage> {
  return storeBytes(await new File(image.uri).bytes());
}

/**
 * Pictures saved before milestone 3 have no fingerprint: add one, and move
 * the file to images/<hash>. Returns null when nothing needed changing.
 */
export async function fingerprintImages(floors: Floor[]): Promise<Floor[] | null> {
  let changed = false;
  const next: Floor[] = [];
  for (const floor of floors) {
    const image = floor.image;
    if (!image || (image.hash && image.bytes !== undefined)) {
      next.push(floor);
      continue;
    }
    try {
      const old = new File(image.uri);
      const stored = await storeBytes(await old.bytes());
      if (old.uri !== stored.uri && old.uri.startsWith(folder().uri)) old.delete();
      next.push({ ...floor, image: { ...image, ...stored } });
      changed = true;
    } catch (error) {
      console.warn("HomeRadar: couldn't read a floor plan picture", error);
      next.push(floor);
    }
  }
  return changed ? next : null;
}

/** Deletes saved pictures no floor uses any more. */
export async function deleteUnusedImages(floors: Floor[]): Promise<void> {
  const used = new Set(floors.flatMap((f) => (f.image ? [new File(f.image.uri).uri] : [])));
  try {
    for (const entry of imageFolder().list()) {
      if (entry instanceof File && !used.has(entry.uri)) entry.delete();
    }
    // Milestone 1 and 2 kept pictures as floor-<id>-<time>.png next to plan.json.
    for (const entry of folder().list()) {
      if (entry instanceof File && /^floor-.*\.png$/.test(entry.name) && !used.has(entry.uri)) entry.delete();
    }
  } catch (error) {
    console.warn("HomeRadar: couldn't tidy old pictures", error);
  }
}
