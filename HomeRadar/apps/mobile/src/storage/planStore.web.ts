import { imageHash, sniffImageMime, type Floor, type ImageMime } from "@homeradar/core";
import type { ImageFile, PickedImage, StoredImage, StoredPlan } from "./types";

/**
 * Browser version, used by the Expo web build. Pictures are kept as data URLs
 * inside the plan in localStorage. Browsers allow about 5 MB there; if a plan
 * is bigger it is kept for this session only.
 */

const KEY = "homeradar.plan";
let memory: StoredPlan | null = null;
/** Pictures written or read this session, by fingerprint. */
const pictures = new Map<string, string>();

export async function loadPlan(): Promise<StoredPlan | null> {
  if (memory) return memory;
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return null;
    const plan = JSON.parse(raw) as StoredPlan;
    memory = plan.version === 1 && Array.isArray(plan.floors) ? plan : null;
    return memory;
  } catch {
    return null;
  }
}

export async function savePlan(plan: StoredPlan): Promise<void> {
  memory = plan;
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(plan));
  } catch (error) {
    console.warn("HomeRadar: the plan is too big for browser storage; it is kept until you reload.", error);
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromDataUrl(url: string): Uint8Array | null {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma < 0 || !url.slice(0, comma).endsWith(";base64")) return null;
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function findPicture(hash: string): string | null {
  const known = pictures.get(hash);
  if (known) return known;
  const floor = memory?.floors.find((f) => f.image?.hash === hash);
  return floor?.image?.uri ?? null;
}

export async function writeImageByHash(hash: string, mime: ImageMime, bytes: Uint8Array): Promise<string> {
  const url = `data:${mime};base64,${toBase64(bytes)}`;
  pictures.set(hash, url);
  return url;
}

export async function readImageByHash(hash: string): Promise<ImageFile | null> {
  const url = findPicture(hash);
  const bytes = url ? fromDataUrl(url) : null;
  const mime = bytes ? sniffImageMime(bytes) : null;
  return bytes && mime ? { bytes, mime } : null;
}

export async function imageUriByHash(hash: string): Promise<string | null> {
  return findPicture(hash);
}

async function readBytes(uri: string): Promise<Uint8Array> {
  const fromUrl = fromDataUrl(uri);
  if (fromUrl) return fromUrl;
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}

async function storeBytes(bytes: Uint8Array): Promise<StoredImage> {
  const mime = sniffImageMime(bytes);
  if (!mime) throw new Error("Not a PNG, JPEG or WebP picture");
  const hash = imageHash(bytes);
  return { uri: await writeImageByHash(hash, mime, bytes), hash, bytes: bytes.length };
}

export async function storePickedImage(image: PickedImage): Promise<StoredImage> {
  return storeBytes(await readBytes(image.uri));
}

export async function fingerprintImages(floors: Floor[]): Promise<Floor[] | null> {
  let changed = false;
  const next: Floor[] = [];
  for (const floor of floors) {
    const image = floor.image;
    if (!image || (image.hash && image.bytes !== undefined)) {
      if (image?.hash) pictures.set(image.hash, image.uri);
      next.push(floor);
      continue;
    }
    try {
      next.push({ ...floor, image: { ...image, ...(await storeBytes(await readBytes(image.uri))) } });
      changed = true;
    } catch (error) {
      console.warn("HomeRadar: couldn't read a floor plan picture", error);
      next.push(floor);
    }
  }
  return changed ? next : null;
}

export async function deleteUnusedImages(floors: Floor[]): Promise<void> {
  const used = new Set(floors.flatMap((f) => (f.image?.hash ? [f.image.hash] : [])));
  for (const hash of [...pictures.keys()]) if (!used.has(hash)) pictures.delete(hash);
}
