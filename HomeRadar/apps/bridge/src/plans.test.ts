import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addRectRoom, createEmptyFloor, setFloorImage, toSharedFloors, type SharedFloor } from "@homeradar/core";
import { IMAGE_DIR, PLAN_FILE, PlanStore, sha256Base64Url } from "./plans";

function jpeg(size: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 13 + seed * 101) % 256;
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
}

function floors(rooms = 1, pictureHash?: string): SharedFloor[] {
  let floor = createEmptyFloor("main", "Main", 0);
  if (pictureHash) floor = setFloorImage(floor, { uri: "file:///x.jpg", widthPx: 1000, heightPx: 800, hash: pictureHash, bytes: 10 }, 10);
  for (let i = 0; i < rooms; i += 1) floor = addRectRoom(floor, { x: i * 2000, y: 0, width: 1500, height: 1500 }, `Room ${i + 1}`).floor;
  return toSharedFloors([floor])!;
}

describe("PlanStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-plans-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("saves revisions and refuses a save based on an old one", async () => {
    const store = await PlanStore.open(dir);
    expect(store.plan).toBeNull();
    const first = await store.save(0, floors(1), "Phone 1", 1000);
    expect(first).toMatchObject({ ok: true, plan: { revision: 1, updatedBy: "Phone 1", updatedAt: 1000 } });
    expect(await store.save(0, floors(2), "Phone 2")).toMatchObject({ ok: false, code: "conflict", plan: { revision: 1 } });
    expect(await store.save(1, floors(2), "Phone 2")).toMatchObject({ ok: true, plan: { revision: 2 } });
    expect(store.overview()).toMatchObject({ revision: 2, rooms: 2, radars: 0, floorNames: ["Main"], updatedBy: "Phone 2" });
  });

  it("only one of two saves from the same revision wins", async () => {
    const store = await PlanStore.open(dir);
    const [a, b] = await Promise.all([store.save(0, floors(1), "Phone 1"), store.save(0, floors(2), "Phone 2")]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(store.plan?.revision).toBe(1);
  });

  it("keeps the plan on disk, readable by the owner only", async () => {
    const store = await PlanStore.open(dir);
    await store.save(0, floors(3), "Phone 1");
    const reopened = await PlanStore.open(dir);
    expect(reopened.plan?.floors[0]?.rooms).toHaveLength(3);
    expect((await stat(join(dir, PLAN_FILE))).mode & 0o777).toBe(0o600);
  });

  it("ignores a damaged plan file", async () => {
    await writeFile(join(dir, PLAN_FILE), "{ not json");
    expect((await PlanStore.open(dir)).plan).toBeNull();
    await writeFile(join(dir, PLAN_FILE), JSON.stringify({ revision: 1, updatedAt: 1, updatedBy: "x", floors: [{ id: "../../x" }] }));
    expect((await PlanStore.open(dir)).plan).toBeNull();
  });

  it("asks for pictures it doesn't have, and stores them by fingerprint", async () => {
    const store = await PlanStore.open(dir);
    const picture = jpeg(5000);
    const hash = sha256Base64Url(picture);
    expect(await store.save(0, floors(1, hash), "Phone 1")).toEqual({ ok: false, code: "missing_image", missing: [hash] });
    await store.writeImage(hash, "image/jpeg", picture);
    expect(await store.readImage(hash)).toEqual({ bytes: picture, mime: "image/jpeg" });
    expect(await store.save(0, floors(1, hash), "Phone 1")).toMatchObject({ ok: true });
    expect(await readdir(join(dir, IMAGE_DIR))).toEqual([`${hash}.jpg`]);
    expect((await PlanStore.open(dir)).hasImage(hash)).toBe(true);
  });

  it("refuses a picture that isn't what it claims", async () => {
    const store = await PlanStore.open(dir);
    const picture = jpeg(100);
    await expect(store.writeImage(sha256Base64Url(jpeg(100, 2)), "image/jpeg", picture)).rejects.toThrow(/damaged/);
    const svg = new TextEncoder().encode("<svg onload=alert(1)>");
    await expect(store.writeImage(sha256Base64Url(svg), "image/png", svg)).rejects.toThrow(/JPEG, PNG or WebP/);
    expect(await readdir(join(dir, IMAGE_DIR))).toEqual([]);
  });

  it("clears out old pictures the plan doesn't use", async () => {
    const store = await PlanStore.open(dir);
    const used = jpeg(300, 0);
    await store.writeImage(sha256Base64Url(used), "image/jpeg", used);
    await store.save(0, floors(1, sha256Base64Url(used)), "Phone 1");
    for (let i = 1; i <= 20; i += 1) {
      const spare = jpeg(300, i);
      await store.writeImage(sha256Base64Url(spare), "image/jpeg", spare);
    }
    const files = await readdir(join(dir, IMAGE_DIR));
    expect(files.length).toBe(13); // the one in use + 12 spare
    expect(files).toContain(`${sha256Base64Url(used)}.jpg`);
  });

  it("clears the shared plan and its pictures", async () => {
    const store = await PlanStore.open(dir);
    const picture = jpeg(300);
    await store.writeImage(sha256Base64Url(picture), "image/jpeg", picture);
    await store.save(0, floors(1, sha256Base64Url(picture)), "Phone 1");
    await store.save(1, floors(2, sha256Base64Url(picture)), "Phone 1");
    await store.clear();
    expect(store.plan).toBeNull();
    expect(await readdir(join(dir, IMAGE_DIR))).toEqual([]);
    expect((await PlanStore.open(dir)).plan).toBeNull();
    // Version numbers keep counting, even after a restart.
    const reopened = await PlanStore.open(dir);
    expect(await reopened.save(0, floors(1), "Phone 2")).toMatchObject({ ok: true, plan: { revision: 3 } });
    expect(JSON.parse(await readFile(join(dir, PLAN_FILE), "utf8"))).toMatchObject({ revision: 3 });
  });
});
