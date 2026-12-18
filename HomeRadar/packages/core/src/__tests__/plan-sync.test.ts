import { describe, expect, it } from "vitest";
import type { Scheduler } from "../connection/base";
import { addRectRoom, createEmptyFloor, setFloorImage, startDrawnFloor } from "../plan/editor";
import type { Floor } from "../plan/types";
import { toBridgeMessage, toPhoneMessage, type PlanBridgeMessage, type PlanPhoneMessage } from "../protocol/index";
import { concatBytes, fromBase64Url, toBase64Url, utf8Encode } from "../secure/encoding";
import {
  IMAGE_CHUNK_BYTES,
  chunkBytes,
  imageHash,
  parseSharedFloors,
  sameSharedFloors,
  sniffImageMime,
  toSharedFloors,
  type ImageMime,
  type SharedPlan,
} from "../sync/plan";
import { PlanSync, type PlanSyncHost, type PlanSyncRecord, type PlanSyncStatus } from "../sync/planSync";

// Core is built without DOM or Node types.
const host = globalThis as unknown as { setTimeout(cb: () => void, ms: number): unknown; queueMicrotask(cb: () => void): void };
const queueMicrotask = (cb: () => void) => host.queueMicrotask(cb);
const tick = () => new Promise<void>((resolve) => host.setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 20; i += 1) await tick();
};

class ManualScheduler implements Scheduler {
  t = 0;
  private seq = 0;
  timers = new Map<number, { at: number; cb: () => void }>();
  now = () => this.t;
  setTimeout = (cb: () => void, ms: number) => {
    const id = ++this.seq;
    this.timers.set(id, { at: this.t + ms, cb });
    return id;
  };
  setInterval = () => 0;
  clearTimeout = (id: unknown) => void this.timers.delete(id as number);
  clearInterval = () => {};
  advance(ms: number) {
    this.t += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.t) {
        this.timers.delete(id);
        timer.cb();
      }
    }
  }
}

/** A JPEG-looking file of the given size. */
function fakeJpeg(size: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 1) bytes[i] = (i * 31 + seed * 7) % 251;
  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  return bytes;
}

/** The bridge's side, in memory, with the same rules as apps/bridge. */
class FakeBridge {
  plan: SharedPlan | null = null;
  images = new Map<string, { mime: ImageMime; bytes: Uint8Array }>();
  phones = new Map<string, { deliver(m: PlanBridgeMessage): void; online: boolean }>();
  uploads = new Map<string, Uint8Array[]>();
  now = 1_700_000_000_000;
  log: string[] = [];

  attach(name: string, deliver: (m: PlanBridgeMessage) => void) {
    this.phones.set(name, { deliver, online: true });
  }

  /** Connects a phone: like the real bridge, it gets the plan right away. */
  greet(name: string) {
    this.to(name, { type: "plan", plan: this.plan });
  }

  private to(name: string, message: PlanBridgeMessage) {
    const phone = this.phones.get(name);
    if (!phone?.online) return;
    // Through JSON and the real validator, as over the wire.
    const checked = toBridgeMessage(JSON.parse(JSON.stringify(message)));
    if (!checked) throw new Error(`bridge sent an invalid ${message.type}`);
    queueMicrotask(() => phone.deliver(checked as PlanBridgeMessage));
  }

  receive(from: string, raw: PlanPhoneMessage) {
    const message = toPhoneMessage(JSON.parse(JSON.stringify(raw)));
    if (!message || message.type === "ping") throw new Error("phone sent an invalid message");
    this.log.push(`${from}:${message.type}`);
    switch (message.type) {
      case "plan_put": {
        const current = this.plan?.revision ?? 0;
        if (message.baseRevision !== current) {
          return this.to(from, { type: "plan_result", requestId: message.requestId, ok: false, code: "conflict", message: "changed", plan: this.plan });
        }
        const missing = [...new Set(message.floors.flatMap((f) => (f.image ? [f.image.hash] : [])))].filter((h) => !this.images.has(h));
        if (missing.length > 0) {
          return this.to(from, { type: "plan_result", requestId: message.requestId, ok: false, code: "missing_image", message: "send them", missing });
        }
        this.now += 1000;
        this.plan = { revision: current + 1, updatedAt: this.now, updatedBy: from, floors: message.floors };
        this.to(from, { type: "plan_result", requestId: message.requestId, ok: true, revision: this.plan.revision, updatedAt: this.now, updatedBy: from });
        for (const name of this.phones.keys()) this.to(name, { type: "plan", plan: this.plan });
        return;
      }
      case "image_put": {
        const parts = message.index === 0 ? [] : this.uploads.get(message.hash) ?? [];
        parts.push(fromBase64Url(message.data));
        this.uploads.set(message.hash, parts);
        if (parts.length < message.total) return;
        this.uploads.delete(message.hash);
        const bytes = concatBytes(...parts);
        if (imageHash(bytes) !== message.hash) return this.to(from, { type: "image_failed", hash: message.hash, message: "damaged" });
        this.images.set(message.hash, { mime: message.mime, bytes });
        return this.to(from, { type: "image_stored", hash: message.hash });
      }
      case "image_get": {
        const file = this.images.get(message.hash);
        if (!file) return this.to(from, { type: "image_missing", hash: message.hash });
        const chunks = chunkBytes(file.bytes);
        chunks.forEach((chunk, index) =>
          this.to(from, { type: "image_data", hash: message.hash, mime: file.mime, index, total: chunks.length, data: toBase64Url(chunk) }),
        );
      }
    }
  }
}

/** A phone: its stored plan, pictures and sync record. */
class FakePhone implements PlanSyncHost {
  floors: Floor[];
  record: PlanSyncRecord | null = null;
  images = new Map<string, { mime: ImageMime; bytes: Uint8Array }>();
  sync: PlanSync;
  statuses: PlanSyncStatus[] = [];
  online = false;

  constructor(
    readonly name: string,
    readonly bridge: FakeBridge,
    floors: Floor[],
    scheduler = new ManualScheduler(),
    readOnly = false,
  ) {
    this.floors = floors;
    this.sync = new PlanSync({ bridgeId: "bridge-1", host: this, floors, scheduler, readOnly });
    this.sync.subscribe((s) => this.statuses.push(s));
    bridge.attach(name, (m) => this.sync.handle(m));
  }

  connect() {
    this.online = true;
    this.bridge.phones.get(this.name)!.online = true;
    this.sync.setOnline(true);
    this.bridge.greet(this.name);
  }

  disconnect() {
    this.online = false;
    this.bridge.phones.get(this.name)!.online = false;
    this.sync.setOnline(false);
  }

  edit(change: (floors: Floor[]) => Floor[]) {
    this.floors = change(this.floors);
    this.sync.localChanged(this.floors);
  }

  addPicture(floorId: string, bytes: Uint8Array) {
    const hash = imageHash(bytes);
    this.images.set(hash, { mime: "image/jpeg", bytes });
    this.edit((floors) =>
      floors.map((f) =>
        f.id === floorId
          ? setFloorImage(f, { uri: `file:///${this.name}/${hash}.jpg`, widthPx: 2000, heightPx: 1500, hash, bytes: bytes.length }, 5)
          : f,
      ),
    );
  }

  send(message: PlanPhoneMessage): boolean {
    if (!this.online) return false;
    queueMicrotask(() => this.bridge.receive(this.name, message));
    return true;
  }
  async readImage(hash: string) {
    return this.images.get(hash) ?? null;
  }
  async imageUri(hash: string) {
    return this.images.has(hash) ? `file:///${this.name}/${hash}.jpg` : null;
  }
  async writeImage(hash: string, mime: ImageMime, bytes: Uint8Array) {
    this.images.set(hash, { mime, bytes });
    return `file:///${this.name}/${hash}.jpg`;
  }
  async applyPlan(floors: Floor[]) {
    this.floors = floors;
  }
  async saveRecord(record: PlanSyncRecord) {
    this.record = record;
  }
}

const room = (f: Floor, name: string, x1: number, y1: number, x2: number, y2: number): Floor =>
  addRectRoom(f, { x: x1, y: y1, width: x2 - x1, height: y2 - y1 }, name).floor;
const emptyMain = (): Floor[] => [createEmptyFloor("main", "Main", 0)];
const withKitchen = (floors: Floor[]): Floor[] => floors.map((f) => room(f, "Kitchen", 0, 0, 4000, 3000));
const drawnHouse = (): Floor[] => withKitchen([startDrawnFloor(createEmptyFloor("main", "Main", 0), 12_000, 9_000)]);

describe("shared plan format", () => {
  it("drops file paths and rebuilds them on the other side", () => {
    const bytes = fakeJpeg(1000);
    const hash = imageHash(bytes);
    const floor = setFloorImage(createEmptyFloor("main", "Main", 0), { uri: "file:///a.jpg", widthPx: 100, heightPx: 80, hash, bytes: 1000 }, 50);
    const shared = toSharedFloors([floor])!;
    expect(JSON.stringify(shared)).not.toContain("file:///");
    expect(shared[0]!.image).toMatchObject({ hash, bytes: 1000, widthPx: 100 });
    expect(parseSharedFloors(JSON.parse(JSON.stringify(shared)))).toEqual(shared);
  });

  it("can't share a picture that hasn't been fingerprinted", () => {
    const floor = setFloorImage(createEmptyFloor("main", "Main", 0), { uri: "file:///a.jpg", widthPx: 100, heightPx: 80 }, 50);
    expect(toSharedFloors([floor])).toBeNull();
  });

  it("refuses malformed or oversized plans", () => {
    const good = toSharedFloors(drawnHouse())!;
    expect(parseSharedFloors(good)).not.toBeNull();
    const bad = (change: (f: Record<string, any>) => void) => {
      const copy = JSON.parse(JSON.stringify(good));
      change(copy[0]);
      return parseSharedFloors(copy);
    };
    expect(bad((f) => (f.name = "x".repeat(61)))).toBeNull();
    expect(bad((f) => (f.rooms[0].polygon = [{ x: 0, y: 0 }]))).toBeNull();
    expect(bad((f) => (f.rooms[0].polygon[0].x = Number.NaN))).toBeNull();
    expect(bad((f) => (f.rooms[0].polygon[0].x = 50_000))).toBeNull();
    expect(bad((f) => (f.rooms = Array.from({ length: 41 }, (_, i) => ({ ...f.rooms[0], id: `r${i}` }))))).toBeNull();
    expect(bad((f) => f.rooms.push({ ...f.rooms[0] }))).toBeNull(); // duplicate id
    expect(bad((f) => (f.image = { hash: "nope", bytes: 1, widthPx: 1, heightPx: 1, mmPerPx: 1, calibrated: false }))).toBeNull();
    expect(bad((f) => (f.id = "../etc"))).toBeNull();
    expect(parseSharedFloors(Array.from({ length: 7 }, (_, i) => ({ ...good[0], id: `f${i}` })))).toBeNull();
  });

  it("compares plans by content, not key order", () => {
    const a = toSharedFloors(drawnHouse())!;
    const reordered = a.map((f) => Object.fromEntries(Object.entries(f).reverse())) as typeof a;
    expect(sameSharedFloors(a, reordered)).toBe(true);
    expect(sameSharedFloors(a, parseSharedFloors(JSON.parse(JSON.stringify(a)))!)).toBe(true);
    expect(sameSharedFloors(a, toSharedFloors(emptyMain())!)).toBe(false);
  });

  it("recognises picture formats by their first bytes", () => {
    expect(sniffImageMime(fakeJpeg(10))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImageMime(utf8Encode("<svg>"))).toBeNull();
  });
});

describe("plan protocol messages", () => {
  it("accepts a plan_put and rejects junk", () => {
    const floors = toSharedFloors(drawnHouse())!;
    expect(toPhoneMessage({ type: "plan_put", requestId: "p1", baseRevision: 0, floors })).toMatchObject({ type: "plan_put" });
    expect(toPhoneMessage({ type: "plan_put", requestId: "p1", baseRevision: -1, floors })).toBeNull();
    expect(toPhoneMessage({ type: "plan_put", requestId: "p 1", baseRevision: 0, floors })).toBeNull();
    expect(toPhoneMessage({ type: "plan_put", requestId: "p1", baseRevision: 0, floors: "x" })).toBeNull();
  });

  it("checks picture pieces", () => {
    const bytes = fakeJpeg(IMAGE_CHUNK_BYTES + 10);
    const hash = imageHash(bytes);
    const chunk = toBase64Url(bytes.subarray(0, IMAGE_CHUNK_BYTES));
    const put = { type: "image_put", hash, mime: "image/jpeg", bytes: bytes.length, index: 0, total: 2, data: chunk };
    expect(toPhoneMessage(put)).not.toBeNull();
    expect(toPhoneMessage({ ...put, total: 3 })).toBeNull(); // doesn't match the size
    expect(toPhoneMessage({ ...put, index: 2 })).toBeNull();
    expect(toPhoneMessage({ ...put, mime: "image/svg+xml" })).toBeNull();
    expect(toPhoneMessage({ ...put, data: chunk + "AAAA" })).toBeNull(); // bigger than a piece
    expect(toPhoneMessage({ ...put, bytes: 16 * 1024 * 1024, total: 256 })).toBeNull();
  });

  it("checks results from the bridge", () => {
    expect(toBridgeMessage({ type: "plan", plan: null })).toEqual({ type: "plan", plan: null });
    expect(toBridgeMessage({ type: "plan", plan: { revision: 0, updatedAt: 1, updatedBy: "x", floors: [] } })).toBeNull();
    expect(toBridgeMessage({ type: "plan_result", requestId: "p1", ok: true, revision: 3, updatedAt: 1, updatedBy: "Phone 1" })).toMatchObject({ ok: true });
    expect(toBridgeMessage({ type: "plan_result", requestId: "p1", ok: false, code: "missing_image", message: "", missing: ["x"] })).toBeNull();
    expect(toBridgeMessage({ type: "plan_result", requestId: "p1", ok: false, code: "teapot", message: "" })).toBeNull();
  });
});

describe("PlanSync", () => {
  it("uploads this phone's plan when the bridge has none", async () => {
    const bridge = new FakeBridge();
    const phone = new FakePhone("Phone 1", bridge, drawnHouse());
    phone.connect();
    await settle();
    expect(bridge.plan?.revision).toBe(1);
    expect(sameSharedFloors(bridge.plan!.floors, toSharedFloors(phone.floors)!)).toBe(true);
    expect(phone.record).toEqual({ bridgeId: "bridge-1", revision: 1, dirty: false });
    expect(phone.sync.status).toMatchObject({ kind: "synced", revision: 1, updatedBy: "Phone 1" });
  });

  it("says so when there's no plan anywhere", async () => {
    const bridge = new FakeBridge();
    const phone = new FakePhone("Phone 1", bridge, emptyMain());
    phone.connect();
    await settle();
    expect(phone.sync.status).toEqual({ kind: "empty" });
    expect(bridge.log).toEqual([]);
  });

  it("sends pictures the bridge doesn't have, in pieces, then the plan", async () => {
    const bridge = new FakeBridge();
    const phone = new FakePhone("Phone 1", bridge, emptyMain());
    phone.connect();
    await settle();
    const picture = fakeJpeg(IMAGE_CHUNK_BYTES * 2 + 123);
    phone.addPicture("main", picture);
    await settle();
    expect(bridge.log.filter((l) => l.endsWith("image_put"))).toHaveLength(3);
    expect(bridge.images.get(imageHash(picture))?.bytes).toEqual(picture);
    expect(bridge.plan?.floors[0]?.image?.hash).toBe(imageHash(picture));
    expect(phone.sync.status.kind).toBe("synced");

    // Saving again doesn't send the picture again.
    phone.edit(withKitchen);
    await settle();
    expect(bridge.log.filter((l) => l.endsWith("image_put"))).toHaveLength(3);
    expect(bridge.plan?.revision).toBe(2);
  });

  it("gives a second phone the plan, pictures included", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    one.connect();
    await settle();
    const picture = fakeJpeg(5000, 2);
    one.addPicture("main", picture);
    await settle();

    const two = new FakePhone("Phone 2", bridge, emptyMain());
    two.connect();
    await settle();
    expect(two.images.get(imageHash(picture))?.bytes).toEqual(picture);
    expect(two.floors[0]!.image?.uri).toBe(`file:///Phone 2/${imageHash(picture)}.jpg`);
    expect(two.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen"]);
    expect(two.record).toEqual({ bridgeId: "bridge-1", revision: 2, dirty: false });
    expect(two.sync.status.kind).toBe("synced");
  });

  it("follows edits made on another phone while connected", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    const two = new FakePhone("Phone 2", bridge, emptyMain());
    one.connect();
    await settle();
    two.connect();
    await settle();
    one.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    await settle();
    expect(two.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen", "Office"]);
    expect(two.sync.status).toMatchObject({ kind: "synced", revision: 2 });
  });

  it("asks before replacing anything when both phones changed the plan", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    const two = new FakePhone("Phone 2", bridge, emptyMain());
    one.connect();
    two.connect();
    await settle();
    expect(two.sync.status.kind).toBe("synced");

    // Phone 2 goes offline and edits; meanwhile Phone 1 saves.
    two.disconnect();
    two.edit((floors) => floors.map((f) => room(f, "Bedroom", 0, 4000, 4000, 8000)));
    one.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    await settle();
    two.connect();
    await settle();
    expect(two.sync.status).toMatchObject({ kind: "conflict", editedHere: true, theirs: { rooms: 2, updatedBy: "Phone 1" }, ours: { rooms: 2 } });
    expect(bridge.plan?.revision).toBe(2);
    expect(two.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen", "Bedroom"]);

    two.sync.choose("phone");
    await settle();
    expect(bridge.plan?.revision).toBe(3);
    expect(bridge.plan?.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen", "Bedroom"]);
    expect(one.floors[0]!.rooms.map((r) => r.name)).toEqual(["Kitchen", "Bedroom"]);
    expect(one.sync.status.kind).toBe("synced");
  });

  it("can keep the bridge's plan instead", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    one.connect();
    await settle();
    // A second phone that already had its own, different plan.
    const two = new FakePhone("Phone 2", bridge, withKitchen(withKitchen(emptyMain())));
    two.connect();
    await settle();
    expect(two.sync.status).toMatchObject({ kind: "conflict", editedHere: false });
    two.sync.choose("bridge");
    await settle();
    expect(sameSharedFloors(toSharedFloors(two.floors)!, bridge.plan!.floors)).toBe(true);
    expect(two.sync.status.kind).toBe("synced");
    expect(bridge.plan?.revision).toBe(1);
  });

  it("a wall screen always takes the bridge's plan and never sends its own", async () => {
    const bridge = new FakeBridge();
    // A browser that was once used to draw a different plan.
    const screen = new FakePhone("Screen 1", bridge, withKitchen(withKitchen(emptyMain())), undefined, true);
    screen.connect();
    await settle();
    expect(screen.sync.status).toEqual({ kind: "empty" });
    expect(bridge.log).toEqual([]);
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    one.connect();
    await settle();
    expect(screen.sync.status.kind).toBe("synced");
    expect(sameSharedFloors(toSharedFloors(screen.floors)!, bridge.plan!.floors)).toBe(true);
    // Edits on the screen (there's no editor, but just in case) never go up.
    screen.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    await settle();
    expect(bridge.plan?.revision).toBe(1);
    expect(bridge.log.filter((l) => l.startsWith("Screen 1"))).toEqual([]);
  });

  it("doesn't overwrite a save that landed while it was sending", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    const two = new FakePhone("Phone 2", bridge, emptyMain());
    one.connect();
    two.connect();
    await settle();
    // Both edit at the same moment.
    one.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    two.edit((floors) => floors.map((f) => room(f, "Bedroom", 0, 4000, 4000, 8000)));
    await settle();
    expect(bridge.plan?.revision).toBe(2);
    const kinds = [one.sync.status.kind, two.sync.status.kind].sort();
    expect(kinds).toEqual(["conflict", "synced"]);
  });

  it("an unchanged phone that reconnects just catches up", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, drawnHouse());
    const two = new FakePhone("Phone 2", bridge, emptyMain());
    one.connect();
    two.connect();
    await settle();
    two.disconnect();
    one.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    await settle();
    two.connect();
    await settle();
    expect(two.floors[0]!.rooms).toHaveLength(2);
    expect(two.sync.status.kind).toBe("synced");
  });

  it("edits made offline go up when the bridge is back", async () => {
    const bridge = new FakeBridge();
    const phone = new FakePhone("Phone 1", bridge, drawnHouse());
    phone.connect();
    await settle();
    phone.disconnect();
    phone.edit((floors) => floors.map((f) => room(f, "Office", 5000, 0, 9000, 3000)));
    expect(phone.record?.dirty).toBe(true);
    expect(phone.sync.status.kind).toBe("offline");
    phone.connect();
    await settle();
    expect(bridge.plan?.revision).toBe(2);
    expect(phone.record).toEqual({ bridgeId: "bridge-1", revision: 2, dirty: false });
  });

  it("reports a bridge that doesn't answer, and tries again on the next edit", async () => {
    const bridge = new FakeBridge();
    const scheduler = new ManualScheduler();
    const phone = new FakePhone("Phone 1", bridge, drawnHouse(), scheduler);
    phone.send = () => true; // swallowed
    phone.connect();
    await settle();
    expect(phone.sync.status.kind).toBe("saving");
    scheduler.advance(25_000);
    await settle();
    expect(phone.sync.status).toMatchObject({ kind: "error" });
    phone.send = FakePhone.prototype.send;
    phone.edit(withKitchen);
    await settle();
    expect(bridge.plan?.revision).toBe(1);
    expect(phone.sync.status.kind).toBe("synced");
  });

  it("refuses a picture that doesn't match its hash", async () => {
    const bridge = new FakeBridge();
    const picture = fakeJpeg(3000, 3);
    const hash = imageHash(picture);
    bridge.plan = {
      revision: 1,
      updatedAt: 1,
      updatedBy: "Phone 1",
      floors: toSharedFloors([setFloorImage(createEmptyFloor("main", "Main", 0), { uri: "x", widthPx: 1000, heightPx: 800, hash, bytes: 3000 }, 10)])!,
    };
    bridge.images.set(hash, { mime: "image/jpeg", bytes: fakeJpeg(3000, 4) });
    const phone = new FakePhone("Phone 2", bridge, emptyMain());
    phone.connect();
    await settle();
    expect(phone.sync.status).toMatchObject({ kind: "error", message: expect.stringContaining("damaged") });
    expect(phone.images.size).toBe(0);
    expect(phone.floors[0]!.image).toBeUndefined();
  });

  it("stops cleanly when the connection drops mid-download", async () => {
    const bridge = new FakeBridge();
    const one = new FakePhone("Phone 1", bridge, emptyMain());
    one.connect();
    await settle();
    one.addPicture("main", fakeJpeg(IMAGE_CHUNK_BYTES * 3));
    await settle();
    const two = new FakePhone("Phone 2", bridge, emptyMain());
    two.connect();
    two.disconnect();
    await settle();
    expect(two.sync.status.kind).toBe("offline");
    expect(two.floors[0]!.image).toBeUndefined();
    two.connect();
    await settle();
    expect(two.floors[0]!.image?.hash).toBe(one.floors[0]!.image?.hash);
  });
});
