import { describe, expect, it } from "vitest";
import { DemoConnection, type ConnectionEvent, type Scheduler } from "../connection";
import { sampleHouse } from "../fixtures/sampleHouse";
import {
  HISTORY_LIMITS,
  VisitRecorder,
  activityTimeline,
  addLocalDays,
  demoHistory,
  placesFromLive,
  startOfLocalDay,
  timeByPlace,
  visitsInRange,
  type Place,
  type Visit,
} from "../history";
import type { BridgeLive } from "../home/types";
import type { Track } from "../plan/presence";
import { toBridgeMessage, toPhoneMessage } from "../protocol";

const S = 1000;
const MIN = 60 * S;

const kitchen: Place = { floorId: "ground", roomId: "kitchen", areaId: "kitchen", name: "Kitchen" };
const living: Place = { floorId: "ground", roomId: "living", areaId: null, name: "Living room" };
const bedroom: Place = { floorId: "upstairs", roomId: "bedroom-1", areaId: null, name: "Bedroom" };

/** Feeds the recorder one person's room every 5 s over a list of [place, seconds] stretches. */
function walk(recorder: VisitRecorder, start: number, stretches: [Place | null, number][], personId = "juan"): { visits: Visit[]; end: number } {
  const visits: Visit[] = [];
  let t = start;
  for (const [place, seconds] of stretches) {
    for (let s = 0; s < seconds; s += 5) {
      visits.push(...recorder.observe(t, new Map([[personId, place]])));
      t += 5 * S;
    }
  }
  return { visits, end: t };
}

describe("VisitRecorder", () => {
  it("records a stay from when they walked in to when they were last seen", () => {
    const r = new VisitRecorder();
    const { visits } = walk(r, 0, [
      [kitchen, 120],
      [living, 60],
    ]);
    expect(visits).toEqual([{ ...kitchen, personId: "juan", start: 0, end: 115 * S }]);
    expect(r.ongoing()).toEqual([{ ...living, personId: "juan", start: 120 * S, end: null }]);
  });

  it("leaves out passing through a room for less than 30 s", () => {
    const r = new VisitRecorder();
    const { visits } = walk(r, 0, [
      [kitchen, 120],
      [{ ...living, roomId: "hallway", name: "Hallway" }, 20],
      [bedroom, 120],
    ]);
    expect(visits.map((v) => v.name)).toEqual(["Kitchen"]);
    expect(r.ongoing().map((v) => [v.name, v.start])).toEqual([["Bedroom", 140 * S]]);
  });

  it("keeps one visit through a short step out or a flicker to the next room", () => {
    const r = new VisitRecorder();
    walk(r, 0, [
      [kitchen, 120],
      [living, 20],
      [kitchen, 120],
    ]);
    expect(r.ongoing()).toEqual([{ ...kitchen, personId: "juan", start: 0, end: null }]);
  });

  it("keeps one visit while the phone drops out for less than 2 minutes", () => {
    const r = new VisitRecorder();
    const { visits } = walk(r, 0, [
      [kitchen, 60],
      [null, 100],
      [kitchen, 60],
    ]);
    expect(visits).toEqual([]);
    expect(r.ongoing()).toEqual([{ ...kitchen, personId: "juan", start: 0, end: null }]);
  });

  it("ends the visit when they've been away for 2 minutes", () => {
    const r = new VisitRecorder();
    const { visits } = walk(r, 0, [
      [kitchen, 60],
      [null, 200],
    ]);
    expect(visits).toEqual([{ ...kitchen, personId: "juan", start: 0, end: 55 * S }]);
    expect(r.ongoing()).toEqual([]);
  });

  it("follows each person separately and treats a missing person as not seen", () => {
    const r = new VisitRecorder();
    r.observe(0, new Map([["juan", kitchen], ["ana", living]]));
    r.observe(40 * S, new Map([["juan", kitchen], ["ana", living]]));
    expect(r.ongoing().map((v) => [v.personId, v.name])).toEqual([
      ["juan", "Kitchen"],
      ["ana", "Living room"],
    ]);
    // Ana is no longer in the list (removed from the household, or gone): her visit ends after 2 minutes.
    const ended = r.observe(200 * S, new Map([["juan", kitchen]]));
    expect(ended).toEqual([{ ...living, personId: "ana", start: 0, end: 40 * S }]);
  });

  it("matches rooms by area when they aren't on the plan", () => {
    const r = new VisitRecorder();
    const garage: Place = { floorId: null, roomId: null, areaId: "garage", name: "Garage" };
    walk(r, 0, [
      [garage, 60],
      [{ ...garage, name: "Garage (renamed)" }, 60],
    ]);
    expect(r.ongoing()).toEqual([{ ...garage, name: "Garage (renamed)", personId: "juan", start: 0, end: null }]);
  });

  it("carries visits across a restart, and ends those that went stale meanwhile", () => {
    const r = new VisitRecorder();
    walk(r, 0, [[kitchen, 60]]);
    walk(r, 0, [[bedroom, 60]], "ana");
    const saved = JSON.parse(JSON.stringify(r.checkpoint()));
    const after = new VisitRecorder();
    expect(after.restore(saved, 90 * S)).toEqual([]);
    expect(after.ongoing()).toHaveLength(2);
    // Back in the kitchen: still the same visit.
    after.observe(100 * S, new Map([["juan", kitchen], ["ana", bedroom]]));
    expect(after.ongoing().map((v) => v.start)).toEqual([0, 0]);

    const late = new VisitRecorder();
    expect(late.restore(saved, 10 * MIN)).toEqual([
      { ...kitchen, personId: "juan", start: 0, end: 55 * S },
      { ...bedroom, personId: "ana", start: 0, end: 55 * S },
    ]);
    expect(late.ongoing()).toEqual([]);
  });

  it("forgets a person and clears everything on request", () => {
    const r = new VisitRecorder();
    walk(r, 0, [[kitchen, 60]]);
    walk(r, 0, [[living, 60]], "ana");
    r.forget("ana");
    expect(r.ongoing().map((v) => v.personId)).toEqual(["juan"]);
    r.clear();
    expect(r.ongoing()).toEqual([]);
  });
});

describe("places", () => {
  const floors = sampleHouse.floors;
  const people = [{ id: "alex" }, { id: "robin" }, { id: "sam" }, { id: "kai" }];
  const track = (personId: string | null, floorId: string, roomId: string | null): Track => ({
    id: personId ? `person:${personId}` : "unknown:1",
    personId,
    floorId,
    roomId,
    position: { x: 0, y: 0 },
    source: "phone+radar",
    motion: { state: "still", since: 0 },
  });

  it("uses the dot's room, then the phone's room or area", () => {
    const live: BridgeLive = {
      ts: 0,
      ha: "connected",
      people: [
        { personId: "alex", state: "Kitchen", areaId: "kitchen", areaName: "Kitchen", since: 0 },
        { personId: "robin", state: "Study", areaId: null, areaName: "Study", since: 0 },
        { personId: "sam", state: "Garage", areaId: "garage", areaName: "Garage", since: 0 },
        { personId: "kai", state: "not_home", areaId: null, areaName: null, since: 0 },
      ],
      radars: [],
      tracks: [track("alex", "upstairs", "landing"), track(null, "ground", "living")],
    };
    const places = placesFromLive(floors, people, live);
    // Alex's dot says the landing, even though Bermuda hasn't caught up yet.
    expect(places.get("alex")).toEqual({ floorId: "upstairs", roomId: "landing", areaId: null, name: "Landing" });
    // No dot: the phone's room, matched by name.
    expect(places.get("robin")).toEqual({ floorId: "upstairs", roomId: "study", areaId: null, name: "Study" });
    // An area that isn't on the plan still counts.
    expect(places.get("sam")).toEqual({ floorId: null, roomId: null, areaId: "garage", name: "Garage" });
    expect(places.get("kai")).toBeNull();
  });
});

describe("days and totals", () => {
  const day = new Date(2026, 2, 7).getTime(); // a Saturday, 7 March 2026, local time
  const visit = (place: Place, start: number, end: number | null, personId = "juan"): Visit => ({ ...place, personId, start, end });

  it("cuts visits to the day and runs ongoing ones until now", () => {
    const visits = [
      visit(bedroom, day - 3 * 60 * MIN, day + 7 * 60 * MIN), // overnight
      visit(kitchen, day + 7 * 60 * MIN, day + 8 * 60 * MIN),
      visit(living, day + 9 * 60 * MIN, null),
      visit(kitchen, day - 5 * 60 * MIN, day - 4 * 60 * MIN), // the day before
    ];
    const now = day + 10 * 60 * MIN;
    const today = visitsInRange(visits, day, addLocalDays(day, 1), now);
    expect(today.map((v) => [v.name, (v.until - v.from) / MIN, v.ongoing])).toEqual([
      ["Bedroom", 7 * 60, false],
      ["Kitchen", 60, false],
      ["Living room", 60, true],
    ]);
    expect(timeByPlace(today).map((t) => [t.place.name, t.ms / MIN])).toEqual([
      ["Bedroom", 420],
      ["Kitchen", 60],
      ["Living room", 60],
    ]);
  });

  it("adds up time in the same room across visits", () => {
    const visits = visitsInRange(
      [visit(kitchen, day, day + 10 * MIN), visit(living, day + 10 * MIN, day + 15 * MIN), visit({ ...kitchen, name: "Kitchen (old name)" }, day + 15 * MIN, day + 45 * MIN)],
      day,
      addLocalDays(day, 1),
      day + 60 * MIN,
    );
    expect(timeByPlace(visits).map((t) => [t.place.name, t.ms / MIN])).toEqual([
      ["Kitchen", 40],
      ["Living room", 5],
    ]);
  });

  it("splits each room's time by person", () => {
    const visits = visitsInRange(
      [
        visit(kitchen, day, day + 10 * MIN, "juan"),
        visit(kitchen, day + 5 * MIN, day + 35 * MIN, "alex"),
        visit(living, day + 10 * MIN, day + 20 * MIN, "juan"),
      ],
      day,
      addLocalDays(day, 1),
      day + 60 * MIN,
    );
    const totals = timeByPlace(visits);
    expect(totals.map((t) => [t.place.name, t.ms / MIN, t.people.map((p) => [p.personId, p.ms / MIN])])).toEqual([
      ["Kitchen", 40, [["alex", 30], ["juan", 10]]],
      ["Living room", 10, [["juan", 10]]],
    ]);
  });

  it("lists visits newest first, with gaps when someone wasn't seen", () => {
    const to = addLocalDays(day, 1);
    const now = day + 12 * 60 * MIN;
    const visits = visitsInRange(
      [
        visit(bedroom, day, day + 7 * 60 * MIN),
        visit(kitchen, day + 7 * 60 * MIN + 2 * MIN, day + 8 * 60 * MIN), // 2 min apart: no gap
        visit(living, day + 9 * 60 * MIN, day + 10 * 60 * MIN), // an hour out
        visit(living, day + 6 * 60 * MIN, null, "alex"), // still there
      ],
      day,
      to,
      now,
    );
    const rows = activityTimeline(visits, { gapMs: 10 * MIN, now, from: day, to }).map((e) =>
      e.kind === "visit"
        ? `${e.visit.personId} ${e.visit.name} ${(e.visit.from - day) / MIN}`
        : `${e.personId} gap ${(e.from - day) / MIN}-${(e.until - day) / MIN}${e.ongoing ? " now" : ""}`,
    );
    expect(rows).toEqual([
      "juan gap 600-720 now",
      "juan Living room 540",
      "juan gap 480-540",
      "juan Kitchen 422",
      "alex Living room 360",
      "juan Bedroom 0",
    ]);

    // A past day has no "until now" gap.
    const yesterday = addLocalDays(day, -1);
    const past = visitsInRange([visit(kitchen, yesterday, yesterday + 60 * MIN)], yesterday, day, now);
    expect(activityTimeline(past, { gapMs: 10 * MIN, now, from: yesterday, to: day })).toHaveLength(1);
  });

  it("steps through local days", () => {
    const start = startOfLocalDay(day + 15 * 60 * MIN);
    expect(start).toBe(day);
    expect(new Date(addLocalDays(start, 1)).getDate()).toBe(8);
    expect(new Date(addLocalDays(start, -7)).getDate()).toBe(28);
    expect(new Date(addLocalDays(start, -7)).getHours()).toBe(0);
  });
});

describe("demo history", () => {
  const now = new Date(2026, 2, 7, 15, 30).getTime();

  it("fills in past days with a believable routine", () => {
    const visits = demoHistory(sampleHouse, { now, days: 30, seed: 7 });
    const first = addLocalDays(startOfLocalDay(now), -30);
    expect(visits.length).toBeGreaterThan(30 * 2 * 10);
    expect(visits.every((v) => v.end !== null && v.end > v.start && v.end <= now && v.end > first)).toBe(true);
    // Nobody is in two rooms at once.
    for (const person of sampleHouse.people) {
      const mine = visits.filter((v) => v.personId === person.id);
      for (let i = 1; i < mine.length; i++) expect(mine[i]!.start).toBeGreaterThanOrEqual(mine[i - 1]!.end!);
    }
    // Every visit is a room on the plan.
    const rooms = new Set(sampleHouse.floors.flatMap((f) => f.rooms.map((r) => `${f.id}/${r.id}`)));
    expect(visits.every((v) => rooms.has(`${v.floorId}/${v.roomId}`))).toBe(true);
    // Nights in the main bedroom.
    const night = new Date(2026, 2, 5, 3, 0).getTime();
    const atNight = visits.filter((v) => v.start <= night && v.end! > night);
    expect(atNight.map((v) => v.name)).toEqual(["Primary bedroom", "Primary bedroom"]);
  });

  it("is the same every time for the same day", () => {
    const a = demoHistory(sampleHouse, { now, days: 5, seed: 7 });
    const b = demoHistory(sampleHouse, { now: now + 2 * MIN, days: 5, seed: 7 });
    const before = (vs: Visit[]) => vs.filter((v) => v.end! < now - 60 * MIN);
    expect(before(b)).toEqual(before(a));
  });

  it("is empty for a house without rooms", () => {
    expect(demoHistory({ ...sampleHouse, floors: [] }, { now, days: 5 })).toEqual([]);
  });
});

describe("history messages", () => {
  const visit: Visit = { ...kitchen, personId: "juan", start: 1, end: null };

  it("accepts a valid request and answer", () => {
    expect(toPhoneMessage({ type: "history_get", requestId: "h1", from: 0, to: 86_400_000 })).toEqual({ type: "history_get", requestId: "h1", from: 0, to: 86_400_000 });
    expect(toPhoneMessage({ type: "history_clear", extra: 1 })).toEqual({ type: "history_clear" });
    const answer = { type: "history", requestId: "h1", ok: true, keepDays: 30, now: 5, visits: [visit], truncated: false };
    expect(toBridgeMessage(answer)).toEqual(answer);
    expect(toBridgeMessage({ type: "history", requestId: "h1", ok: false, message: "No" })).toEqual({ type: "history", requestId: "h1", ok: false, message: "No" });
    expect(toBridgeMessage({ type: "history_cleared", at: 3 })).toEqual({ type: "history_cleared", at: 3 });
  });

  it("refuses ranges that are backwards or too long", () => {
    expect(toPhoneMessage({ type: "history_get", requestId: "h1", from: 10, to: 5 })).toBeNull();
    expect(toPhoneMessage({ type: "history_get", requestId: "h1", from: 0, to: HISTORY_LIMITS.rangeMs + 1 })).toBeNull();
    expect(toPhoneMessage({ type: "history_get", requestId: "bad id!", from: 0, to: 5 })).toBeNull();
  });

  it("refuses malformed visits", () => {
    const answer = (v: unknown) => toBridgeMessage({ type: "history", requestId: "h1", ok: true, keepDays: 30, now: 5, visits: [v], truncated: false });
    expect(answer({ ...visit, end: 0, start: 5 })).toBeNull();
    expect(answer({ ...visit, name: 3 })).toBeNull();
    expect(answer({ ...visit, name: "x".repeat(HISTORY_LIMITS.nameLength + 1) })).toBeNull();
    expect(answer({ ...visit, roomId: undefined })).toBeNull();
    // Extra fields are dropped.
    expect(toBridgeMessage({ type: "history", requestId: "h1", ok: true, keepDays: 30, now: 5, visits: [{ ...visit, x: 1 }] })).toMatchObject({ visits: [visit], truncated: false });
  });

  it("reads which features a bridge has, ignoring ones it doesn't know", () => {
    const hello = { type: "hello", bridgeId: "b", bridgeName: "Mac", version: "0.5.0", protocol: 2 };
    expect(toBridgeMessage(hello)).toMatchObject({ features: [] });
    expect(toBridgeMessage({ ...hello, features: ["history", "teleport"] })).toMatchObject({ features: ["history"] });
  });
});

describe("DemoConnection history", () => {
  function manual() {
    let now = new Date(2026, 2, 7, 15, 30).getTime();
    let callback: (() => void) | null = null;
    const scheduler: Scheduler = {
      now: () => now,
      setInterval: (cb) => ((callback = cb), 1),
      clearInterval: () => (callback = null),
      setTimeout: () => 0,
      clearTimeout: () => {},
    };
    return {
      scheduler,
      get now() {
        return now;
      },
      run(ms: number) {
        for (let t = 0; t < ms; t += 250) {
          now += 250;
          callback?.();
        }
      },
    };
  }

  it("has made-up past days, then records what it simulates", async () => {
    const clock = manual();
    const demo = new DemoConnection({ config: sampleHouse, scheduler: clock.scheduler });
    expect(await demo.history(0, 1)).toEqual({ ok: false, reason: "offline" });
    await demo.connect();
    const start = clock.now;
    const yesterday = addLocalDays(startOfLocalDay(start), -1);
    const past = await demo.history(yesterday, addLocalDays(yesterday, 1));
    expect(past.ok && past.visits.length).toBeGreaterThan(10);
    expect(past.ok && past.keepDays).toBe(30);

    clock.run(10 * MIN);
    const recent = await demo.history(start, clock.now + 1);
    expect(recent.ok).toBe(true);
    const live = recent.ok ? recent.visits.filter((v) => v.start >= start) : [];
    expect(live.length).toBeGreaterThan(0);
    expect(new Set(live.map((v) => v.personId))).toEqual(new Set(sampleHouse.people.map((p) => p.id)));

    const events: ConnectionEvent[] = [];
    demo.subscribe((e) => events.push(e));
    expect(demo.clearHistory()).toBe(true);
    expect(events).toContainEqual({ type: "history_cleared" });
    const cleared = await demo.history(yesterday, clock.now);
    expect(cleared.ok && cleared.visits).toEqual([]);
    demo.disconnect();
  });
});
