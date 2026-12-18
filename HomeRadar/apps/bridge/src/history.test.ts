import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Place, Visit } from "@homeradar/core";
import { HistoryStore } from "./history";

const S = 1000;
const MIN = 60 * S;
const DAY = 24 * 60 * MIN;

const kitchen: Place = { floorId: "main", roomId: "kitchen", areaId: "kitchen", name: "Kitchen" };
const living: Place = { floorId: "main", roomId: "living-room", areaId: null, name: "Living room" };
const loft: Place = { floorId: "upper", roomId: "loft", areaId: null, name: "Loft" };

describe("HistoryStore", () => {
  let dir: string;
  let clock: number;
  const open = (keepDays = 30) => HistoryStore.open(dir, { keepDays, now: () => clock });
  /** Juan (and Ana) in a room every 5 s for `seconds`. */
  const stay = (store: HistoryStore, places: Record<string, Place | null>, seconds: number) => {
    for (let s = 0; s < seconds; s += 5) {
      store.observe(clock, new Map(Object.entries(places)));
      clock += 5 * S;
    }
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "homeradar-history-"));
    clock = Date.UTC(2026, 2, 7, 9, 0);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("saves finished visits to day files only the bridge's user can read", async () => {
    const store = await open();
    const start = clock;
    stay(store, { juan: kitchen }, 120);
    stay(store, { juan: living }, 60);
    await store.close();
    expect(await readdir(join(dir, "history"))).toEqual(["2026-03-07.jsonl", "ongoing.json"]);
    const file = join(dir, "history", "2026-03-07.jsonl");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "history"))).mode & 0o777).toBe(0o700);
    const lines = (await readFile(file, "utf8")).trim().split("\n").map((l) => JSON.parse(l) as Visit);
    expect(lines).toEqual([{ ...kitchen, personId: "juan", start, end: start + 115 * S }]);
    // Only rooms and times: no positions.
    expect(Object.keys(lines[0]!).sort()).toEqual(["areaId", "end", "floorId", "name", "personId", "roomId", "start"]);
  });

  it("answers a range with finished and ongoing visits", async () => {
    const store = await open();
    const start = clock;
    stay(store, { juan: kitchen, ana: loft }, 120);
    stay(store, { juan: living, ana: loft }, 60);
    const { visits, truncated } = store.query(start, clock + 1);
    expect(truncated).toBe(false);
    expect(visits.map((v) => [v.personId, v.name, v.end === null])).toEqual([
      ["juan", "Kitchen", false],
      ["ana", "Loft", true],
      ["juan", "Living room", true],
    ]);
    // Ongoing visits run until now.
    expect(store.query(clock - 30 * S, clock + MIN).visits.map((v) => v.name)).toEqual(["Loft", "Living room"]);
    expect(store.query(start - 2 * MIN, start).visits).toEqual([]);
    await store.close();
  });

  it("carries on the same visit after a quick restart", async () => {
    let store = await open();
    const start = clock;
    stay(store, { juan: kitchen }, 90);
    await store.close();
    clock += 30 * S;
    store = await open();
    expect(store.query(start, clock).visits).toEqual([{ ...kitchen, personId: "juan", start, end: null }]);
    stay(store, { juan: kitchen }, 30);
    expect(store.count).toBe(1);
    await store.close();
  });

  it("ends visits where they were last seen after a long time off", async () => {
    let store = await open();
    const start = clock;
    stay(store, { juan: kitchen }, 90);
    await store.close();
    clock += 30 * MIN;
    store = await open();
    expect(store.query(start, clock).visits).toEqual([{ ...kitchen, personId: "juan", start, end: start + 85 * S }]);
    await store.close();
    // And it was saved: still there after another restart.
    store = await open();
    expect(store.count).toBe(1);
    await store.close();
  });

  it("deletes visits older than the days it keeps", async () => {
    let store = await open(7);
    stay(store, { juan: kitchen }, 60);
    stay(store, { juan: null }, 180);
    await store.close();
    clock += 6 * DAY;
    stay((store = await open(7)), { juan: living }, 60);
    stay(store, { juan: null }, 180);
    expect(store.count).toBe(2);
    await store.close();
    clock += 2 * DAY;
    store = await open(7);
    expect(store.query(0, clock).visits.map((v) => v.name)).toEqual(["Living room"]);
    await store.close();
    expect(await readdir(join(dir, "history"))).toEqual(["2026-03-13.jsonl"]);
  });

  it("trims to the last 24 hours when the plan says so, on disk too", async () => {
    // 20:00 one day, then 09:00 the next: the evening visit is within 24 hours, the morning one isn't.
    clock = Date.UTC(2026, 2, 7, 8, 0);
    let store = await open();
    stay(store, { juan: kitchen }, 60);
    stay(store, { juan: null }, 180);
    clock = Date.UTC(2026, 2, 7, 20, 0);
    stay(store, { juan: loft }, 60);
    stay(store, { juan: null }, 180);
    clock = Date.UTC(2026, 2, 8, 9, 0);
    stay(store, { juan: living }, 60);
    stay(store, { juan: null }, 180);
    expect(store.count).toBe(3);
    await store.setKeepDays(1);
    expect(store.keepDays).toBe(1);
    expect(store.query(0, clock).visits.map((v) => v.name)).toEqual(["Loft", "Living room"]);
    await store.close();
    const yesterday = await readFile(join(dir, "history", "2026-03-07.jsonl"), "utf8");
    expect(yesterday).toContain("Loft");
    expect(yesterday).not.toContain("Kitchen");
    store = await open(1);
    expect(store.count).toBe(2);
    // More days again (a plan bought): nothing comes back, nothing else goes.
    await store.setKeepDays(30);
    expect(store.count).toBe(2);
    await store.close();
  });

  it("forgets one person, or everyone", async () => {
    let store = await open();
    stay(store, { juan: kitchen, ana: living }, 60);
    stay(store, { juan: null, ana: null }, 180);
    stay(store, { juan: loft, ana: kitchen }, 60);
    await store.forgetPerson("ana");
    expect(new Set(store.query(0, clock + 1).visits.map((v) => v.personId))).toEqual(new Set(["juan"]));
    await store.close();
    store = await open();
    expect(new Set(store.query(0, clock + 1).visits.map((v) => v.personId))).toEqual(new Set(["juan"]));

    await store.clear();
    expect(store.count).toBe(0);
    expect(await readdir(join(dir, "history"))).toEqual([]);
    await store.close();
    store = await open();
    expect(store.count).toBe(0);
    await store.close();
  });

  it("skips damaged lines and visits written twice", async () => {
    await HistoryStore.open(dir, { keepDays: 30, now: () => clock }).then((s) => s.close());
    const visit = { ...kitchen, personId: "juan", start: clock - 10 * MIN, end: clock - 5 * MIN };
    await writeFile(join(dir, "history", "2026-03-07.jsonl"), `${JSON.stringify(visit)}\n{"half a line\n${JSON.stringify(visit)}\n${JSON.stringify({ ...visit, end: 1 })}\n`);
    await writeFile(join(dir, "history", "ongoing.json"), "not json");
    const logs: string[] = [];
    const store = await HistoryStore.open(dir, { keepDays: 30, now: () => clock, log: (m) => logs.push(m) });
    expect(store.query(0, clock).visits).toEqual([visit]);
    expect(logs).toEqual(["History: skipped 2 unreadable lines"]);
    await store.close();
  });

  it("keeps answers small enough to send", async () => {
    const store = await open();
    // Someone flitting between rooms every 40 s for 2 days.
    for (let i = 0; i < 2 * 24 * 90; i++) stay(store, { juan: i % 2 ? kitchen : { ...living, name: "x".repeat(100) } }, 40);
    const { visits, truncated } = store.query(0, clock + 1);
    expect(truncated).toBe(true);
    expect(visits.length).toBeLessThanOrEqual(3000);
    expect(JSON.stringify(visits).length).toBeLessThan(600_000);
    // The most recent are the ones kept.
    expect(visits[visits.length - 1]!.end).toBeNull();
    await store.close();
    // Thousands of writes: give it room when the other test suites run at the same time.
  }, 20_000);
});
