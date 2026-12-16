import type { PickedImage, StoredPlan } from "./types";

/**
 * Browser version, used by the Expo web build. Images are kept as data URLs
 * in localStorage. Browsers allow about 5 MB there; if a plan is bigger it is
 * kept for this session only.
 */

const KEY = "homeradar.plan";
let memory: StoredPlan | null = null;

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

export async function persistFloorImage(_floorId: string, image: PickedImage): Promise<string> {
  if (image.uri.startsWith("data:")) return image.uri;
  const blob = await (await fetch(image.uri)).blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function deleteFloorImage(_uri: string): Promise<void> {
  // Data URLs live inside the plan itself.
}
