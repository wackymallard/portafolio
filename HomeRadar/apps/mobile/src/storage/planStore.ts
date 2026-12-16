import { Directory, File, Paths } from "expo-file-system";
import type { Floor } from "@homeradar/core";
import type { PickedImage, StoredPlan } from "./types";

/**
 * Floor plans live in the app's documents folder: plan.json plus one image per
 * floor. Nothing is uploaded anywhere. iOS moves the app's container when the
 * app is updated, so image paths are stored relative ("doc:<name>") and
 * resolved again on every load.
 */

const DOC_PREFIX = "doc:";

function folder(): Directory {
  const dir = new Directory(Paths.document, "homeradar");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function toStored(uri: string): string {
  const dir = folder();
  return uri.startsWith(dir.uri) ? DOC_PREFIX + uri.slice(dir.uri.length).replace(/^\//, "") : uri;
}

function fromStored(uri: string): string {
  return uri.startsWith(DOC_PREFIX) ? new File(folder(), uri.slice(DOC_PREFIX.length)).uri : uri;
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

/** Copies a picked (already resized) image into permanent storage. */
export async function persistFloorImage(floorId: string, image: PickedImage): Promise<string> {
  const target = new File(folder(), `floor-${floorId}-${Date.now()}.png`);
  await new File(image.uri).copy(target);
  return target.uri;
}

export async function deleteFloorImage(uri: string): Promise<void> {
  try {
    const file = new File(uri);
    if (file.exists && file.uri.startsWith(folder().uri)) file.delete();
  } catch {
    // Already gone: nothing to do.
  }
}
