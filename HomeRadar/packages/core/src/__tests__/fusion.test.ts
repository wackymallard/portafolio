import { describe, expect, it } from "vitest";
import { collectDetections, DEFAULT_FUSION, FusionEngine, type PhoneRoom } from "../fusion/index";
import { distance, rectToPolygon, type Point } from "../geometry/index";
import type { RadarFrame } from "../home/types";
import type { Snapshot } from "../plan/presence";
import type { Floor, RadarSensor } from "../plan/types";
import { smoothPosition } from "../smoothing/index";
import { floorToRadar } from "../transform/index";

// Kitchen 0–4 m and living room 4–9 m across, both 4 m deep; a radar on the
// top wall of each, facing down into the room.
const radar = (id: string, roomId: string, x: number): RadarSensor => ({
  id,
  roomId,
  entityPrefix: `sensor.${id}`,
  pose: { x, y: 40, rotationDeg: 90 },
  flipX: false,
  rangeMm: 6000,
  fovDeg: 120,
});
const KITCHEN_RADAR = radar("kitchen_radar", "kitchen", 2000);
const LIVING_RADAR = radar("living_radar", "living", 6500);
const floor: Floor = {
  id: "main",
  name: "Main",
  level: 0,
  widthMm: 9000,
  heightMm: 4000,
  rooms: [
    { id: "kitchen", name: "Kitchen", polygon: rectToPolygon({ x: 0, y: 0, width: 4000, height: 4000 }) },
    { id: "living", name: "Living room", polygon: rectToPolygon({ x: 4000, y: 0, width: 5000, height: 4000 }) },
    { id: "bath", name: "Bath", polygon: rectToPolygon({ x: 0, y: 4000, width: 2500, height: 2000 }) },
  ],
  sensors: [KITCHEN_RADAR, LIVING_RADAR],
};

/** What each radar reports for bodies at these floor points (only the ones it can see). */
function frames(seen: { kitchen?: Point[]; living?: Point[] }, available = { kitchen: true, living: true }): RadarFrame[] {
  const frame = (sensor: RadarSensor, points: Point[] = [], up: boolean): RadarFrame => ({
    id: sensor.entityPrefix,
    available: up,
    // Unknown, so every step counts as a new reading.
    updatedAt: null,
    targets: up ? points.map((p, i) => ({ index: i + 1, ...floorToRadar(p, sensor) })) : [],
  });
  return [frame(KITCHEN_RADAR, seen.kitchen, available.kitchen), frame(LIVING_RADAR, seen.living, available.living)];
}

const phone = (personId: string, roomId: string | null, since = 0): PhoneRoom => ({
  personId,
  floorId: roomId ? "main" : null,
  roomId,
  since,
});

function engine() {
  const e = new FusionEngine();
  e.setFloors([floor]);
  return e;
}

const trackOf = (snapshot: Snapshot, id: string) => snapshot.tracks.find((t) => t.id === id);

describe("radar readings on the plan", () => {
  it("places readings, drops those outside every room, and merges two radars' readings of one body", () => {
    const inKitchen = { x: 2000, y: 2000 };
    const outside = { x: 2000, y: 7000 };
    const doorway = { x: 3950, y: 3000 }; // seen by both radars, 5 cm into the kitchen
    const raw = frames({ kitchen: [inKitchen, outside, doorway], living: [{ x: 4100, y: 3050 }] });
    const detections = collectDetections([floor], raw);
    expect(detections).toHaveLength(2);
    const [a, b] = detections;
    expect(distance(a!.at, inKitchen)).toBeLessThan(1);
    expect(a!.roomId).toBe("kitchen");
    expect(b!.sensorIds).toEqual(["kitchen_radar", "living_radar"]);
    expect(distance(b!.at, { x: 4025, y: 3025 })).toBeLessThan(1);
  });

  it("leaves a room to its own radar, unless that radar is offline", () => {
    // The kitchen radar sees through the doorway into the living room.
    const intoLiving = { x: 4600, y: 2500 };
    expect(collectDetections([floor], frames({ kitchen: [intoLiving] }))).toHaveLength(0);
    expect(collectDetections([floor], frames({ kitchen: [intoLiving] }, { kitchen: true, living: false }))).toHaveLength(1);
  });

  it("counts a reading just inside a wall as in the nearest room", () => {
    const inWall = { x: 2000, y: 4100 }; // 10 cm past the kitchen's bottom wall, into the bath
    const detections = collectDetections([floor], frames({ kitchen: [inWall] }));
    expect(detections[0]?.roomId).toBe("bath");
  });
});

describe("fusion", () => {
  it("names the body in the room the phone is in", () => {
    const e = engine();
    e.step({ ts: 0, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 2000, y: 2000 }] }) });
    const s = e.step({ ts: 500, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 2050, y: 2000 }] }) });
    const juan = trackOf(s, "person:juan");
    expect(juan).toMatchObject({ source: "phone+radar", roomId: "kitchen" });
    expect(distance(juan!.position, { x: 2000, y: 2000 })).toBeLessThan(200);
    expect(s.tracks).toHaveLength(1);
  });

  it("shows a body in another room as unknown, and the person at their phone's room", () => {
    const e = engine();
    let s = e.step({ ts: 0, phones: [phone("juan", "kitchen")], radars: frames({ living: [{ x: 6500, y: 2000 }] }) });
    s = e.step({ ts: 500, phones: [phone("juan", "kitchen")], radars: frames({ living: [{ x: 6500, y: 2000 }] }) });
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone", roomId: "kitchen", position: { x: 2000, y: 2000 } });
    const unknown = s.tracks.find((t) => t.personId === null);
    expect(unknown).toMatchObject({ source: "radar", roomId: "living" });
  });

  it("never shows a reading seen only once (a ghost)", () => {
    const e = engine();
    const s = e.step({ ts: 0, phones: [], radars: frames({ living: [{ x: 6500, y: 2000 }] }) });
    expect(s.tracks).toHaveLength(0);
    const later = e.step({ ts: 4000, phones: [], radars: frames({}) });
    expect(later.tracks).toHaveLength(0);
  });

  it("keeps the name through a doorway while Bermuda catches up", () => {
    const e = engine();
    let t = 0;
    let s = e.step({ ts: t, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 3000, y: 2000 }] }) });
    // Walk at 1 m/s into the living room (through the door at t = 1 s) and stay
    // there; the phone still says kitchen until t = 5 s.
    for (t = 250; t <= 30_000; t += 250) {
      const x = Math.min(6000, 3000 + t);
      const p = { x, y: 2000 };
      const radars = frames(x < 4000 ? { kitchen: [p] } : { living: [p] });
      const room = t >= 5000 ? "living" : "kitchen";
      s = e.step({ ts: t, phones: [phone("juan", room, room === "living" ? 5000 : 0)], radars });
      expect(s.tracks.filter((tr) => tr.personId === null)).toHaveLength(0);
      expect(trackOf(s, "person:juan")?.source).toBe("phone+radar");
    }
    // Well past the grace period: the name stuck because the phone followed.
    expect(trackOf(s, "person:juan")?.roomId).toBe("living");
    expect(distance(trackOf(s, "person:juan")!.position, { x: 6000, y: 2000 })).toBeLessThan(200);
  });

  it("drops the name when the phone stays behind, and the body becomes unknown", () => {
    const e = engine();
    let s = e.step({ ts: 0, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 3500, y: 2000 }] }) });
    s = e.step({ ts: 300, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 3800, y: 2000 }] }) });
    for (let t = 600; t <= DEFAULT_FUSION.labelGraceMs + 2000; t += 500) {
      s = e.step({ ts: t, phones: [phone("juan", "kitchen")], radars: frames({ living: [{ x: 5000, y: 2000 }] }) });
    }
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone", roomId: "kitchen" });
    expect(s.tracks.find((tr) => tr.personId === null)).toMatchObject({ roomId: "living", source: "radar" });
  });

  it("rides out a short dropout without the dot blinking or changing identity", () => {
    const e = engine();
    const at = { x: 6500, y: 2000 };
    e.step({ ts: 0, phones: [], radars: frames({ living: [at] }) });
    const before = e.step({ ts: 300, phones: [], radars: frames({ living: [at] }) });
    const id = before.tracks[0]!.id;
    for (const t of [600, 900, 1200]) {
      const gap = e.step({ ts: t, phones: [], radars: frames({}) });
      expect(gap.tracks.map((tr) => tr.id)).toEqual([id]);
    }
    // Missing for longer: hidden, so no "?" lingers where nobody may be…
    expect(e.step({ ts: 1800, phones: [], radars: frames({}) }).tracks).toHaveLength(0);
    // …but still the same body when the radar sees it again.
    const after = e.step({ ts: 2100, phones: [], radars: frames({ living: [{ x: 6600, y: 2050 }] }) });
    expect(after.tracks.map((tr) => tr.id)).toEqual([id]);
    expect(e.step({ ts: 6000, phones: [], radars: frames({}) }).tracks).toHaveLength(0);
  });

  it("keeps someone sitting still where the radar last saw them, while the phone stays in the room", () => {
    const e = engine();
    const sofa = { x: 7000, y: 3000 };
    let t = 0;
    let s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [sofa] }) });
    for (; t <= 6000; t += 500) s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [sofa] }) });
    expect(trackOf(s, "person:juan")?.motion.state).toBe("still");
    const stillSince = trackOf(s, "person:juan")!.motion.since;
    // The radar loses him.
    for (; t <= 60_000; t += 1000) s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({}) });
    const juan = trackOf(s, "person:juan")!;
    expect(juan).toMatchObject({ source: "phone+radar", held: true, roomId: "living", motion: { state: "still", since: stillSince } });
    expect(distance(juan.position, sofa)).toBeLessThan(200);
    // He walks to the bath (no radar): once the phone follows, he's "phone only" there.
    s = e.step({ ts: t, phones: [phone("juan", "bath", t)], radars: frames({}) });
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone", roomId: "bath" });
    expect(trackOf(s, "person:juan")?.held).toBeUndefined();
  });

  it("doesn't give a still person's name to a dog walking elsewhere in the room", () => {
    const e = engine();
    const sofa = { x: 8200, y: 3000 };
    let t = 0;
    let s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [sofa] }) });
    for (t = 500; t <= 10_000; t += 500) s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: t < 5000 ? [sofa] : [] }) });
    expect(trackOf(s, "person:juan")?.held).toBe(true);
    // The dog trots about by the door, 3 m away.
    for (let x = 4500; x <= 5500; x += 100) {
      t += 300;
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x, y: 1500 }] }) });
    }
    expect(trackOf(s, "person:juan")).toMatchObject({ held: true });
    expect(distance(trackOf(s, "person:juan")!.position, sofa)).toBeLessThan(200);
    expect(s.tracks.filter((tr) => tr.personId === null)).toHaveLength(1);
    // Juan gets up: the radar sees him by the sofa again, and he's tracked.
    for (let i = 0; i < 3; i++) {
      t += 300;
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 5500, y: 1500 }, { x: 8100 - i * 100, y: 2900 }] }) });
    }
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone+radar" });
    expect(trackOf(s, "person:juan")?.held).toBeUndefined();
    expect(distance(trackOf(s, "person:juan")!.position, { x: 7900, y: 2900 })).toBeLessThan(300);
  });

  it("gives a person arriving from a room without radar the body that came in with them, not the dog", () => {
    const e = engine();
    let t = 0;
    const dog = { x: 8000, y: 3000 };
    let s = e.step({ ts: t, phones: [phone("juan", "bath")], radars: frames({ living: [dog] }) });
    for (t = 500; t <= 30_000; t += 500) s = e.step({ ts: t, phones: [phone("juan", "bath")], radars: frames({ living: [dog] }) });
    // Juan walks in from the kitchen side without being seen first (say the kitchen radar is off).
    const off = { kitchen: false, living: true };
    for (let x = 4200; x <= 5000; x += 200) {
      t += 500;
      s = e.step({ ts: t, phones: [phone("juan", "bath")], radars: frames({ living: [dog, { x, y: 2000 }] }, off) });
    }
    // Bermuda catches up.
    t += 500;
    s = e.step({ ts: t, phones: [phone("juan", "living", t - 1000)], radars: frames({ living: [dog, { x: 5200, y: 2000 }] }, off) });
    const juan = trackOf(s, "person:juan")!;
    expect(juan.source).toBe("phone+radar");
    expect(distance(juan.position, { x: 5200, y: 2000 })).toBeLessThan(400);
    expect(s.tracks.find((tr) => tr.personId === null && distance(tr.position, dog) < 300)).toBeDefined();
  });

  it("allows for Bermuda being late: the body that walked in a few seconds before the phone said so", () => {
    const e = engine();
    let s: Snapshot | undefined;
    const early = { x: 4500, y: 1000 }; // came in 4 s before Bermuda noticed
    const late = { x: 4500, y: 3000 }; // came in half a second before
    const change = 10_000;
    for (let t = 0; t <= change; t += 250) {
      const living = [...(t >= change - DEFAULT_FUSION.phoneLagMs ? [early] : []), ...(t >= change - 500 ? [late] : [])];
      const room = t >= change ? "living" : "bath";
      s = e.step({ ts: t, phones: [phone("juan", room, room === "living" ? change : 0)], radars: frames({ living }) });
    }
    s = e.step({ ts: change + 250, phones: [phone("juan", "living", change)], radars: frames({ living: [early, late] }) });
    expect(distance(trackOf(s, "person:juan")!.position, early)).toBeLessThan(200);
  });

  it("drops a name as soon as the phone reports a different room", () => {
    const e = engine();
    let s = e.step({ ts: 0, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 3500, y: 2000 }] }) });
    s = e.step({ ts: 300, phones: [phone("juan", "kitchen")], radars: frames({ kitchen: [{ x: 3800, y: 2000 }] }) });
    // The body walks into the living room…
    for (let t = 600; t <= 3000; t += 300) {
      s = e.step({ ts: t, phones: [phone("juan", "kitchen")], radars: frames({ living: [{ x: 4500, y: 2000 }] }) });
      expect(trackOf(s, "person:juan")?.roomId).toBe("living");
    }
    // …but the phone goes to the bath: that body wasn't Juan.
    s = e.step({ ts: 3300, phones: [phone("juan", "bath", 3300)], radars: frames({ living: [{ x: 4500, y: 2000 }] }) });
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone", roomId: "bath" });
    expect(s.tracks.find((tr) => tr.personId === null)).toMatchObject({ roomId: "living" });
  });

  it("drops a name as soon as the phone reports a different room, even if the body never moved", () => {
    const e = engine();
    let t = 0;
    let s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 6000, y: 2000 }] }) });
    for (t = 300; t <= 3000; t += 300) {
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 6000 + t / 10, y: 2000 }] }) });
    }
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone+radar", roomId: "living" });
    // The phone says the kitchen (Home Assistant changed it a moment ago) while
    // that body stays in the living room: it isn't Juan (it's the dog).
    s = e.step({ ts: 3300, phones: [phone("juan", "kitchen", 3200)], radars: frames({ living: [{ x: 6300, y: 2000 }] }) });
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone", roomId: "kitchen" });
    expect(s.tracks.find((tr) => tr.personId === null)).toMatchObject({ roomId: "living" });
  });

  it("keeps the name through a moment Bermuda doesn't know the room", () => {
    const e = engine();
    let t = 0;
    let s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 6000, y: 2000 }] }) });
    for (t = 300; t <= 3000; t += 300) s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 6000, y: 2000 }] }) });
    for (; t <= 8000; t += 300) s = e.step({ ts: t, phones: [phone("juan", null, 3100)], radars: frames({ living: [{ x: 6000, y: 2000 }] }) });
    expect(trackOf(s, "person:juan")).toMatchObject({ source: "phone+radar", roomId: "living" });
  });

  it("hands a name to the person whose phone says the body's room, when it came in with them", () => {
    const e = engine();
    let s: Snapshot | undefined;
    // A body named Juan in the kitchen walks into the living room at t = 1 s.
    // Juan's phone stays in the kitchen; the guest's phone (away until now)
    // reports the living room at t = 5 s, Bermuda being 4 s late.
    for (let t = 0; t <= 5000; t += 250) {
      const x = Math.min(5000, 3000 + t * 2);
      const p = { x, y: 2000 };
      const guest = t >= 5000 ? phone("guest", "living", 5000) : phone("guest", null);
      s = e.step({ ts: t, phones: [phone("juan", "kitchen"), guest], radars: frames(x < 4000 ? { kitchen: [p] } : { living: [p] }) });
    }
    expect(trackOf(s!, "person:guest")).toMatchObject({ source: "phone+radar", roomId: "living" });
    expect(trackOf(s!, "person:juan")).toMatchObject({ source: "phone", roomId: "kitchen" });
  });

  it("picks someone up in their new room even if the radar lost them on the way out of the old one", () => {
    const e = engine();
    let s: Snapshot | undefined;
    for (let t = 0; t <= 2000; t += 250) {
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x: 5500 - t / 2, y: 2000 }] }) });
    }
    // He walks into the kitchen where the radar is off; the phone follows at once.
    const off = { kitchen: false, living: true };
    for (let t = 2250; t <= 6000; t += 250) s = e.step({ ts: t, phones: [phone("juan", "kitchen", 2250)], radars: frames({}, off) });
    // The kitchen radar comes back.
    for (let t = 6250; t <= 7000; t += 250) {
      s = e.step({ ts: t, phones: [phone("juan", "kitchen", 2250)], radars: frames({ kitchen: [{ x: 3000, y: 2000 }] }) });
    }
    expect(trackOf(s!, "person:juan")).toMatchObject({ source: "phone+radar", roomId: "kitchen" });
    expect(trackOf(s!, "person:juan")?.held).toBeUndefined();
  });

  it("keeps two people's names straight when they walk past each other, even with one reading a second", () => {
    const e = engine();
    const phones = [phone("juan", "living"), phone("guest", "living")];
    let s: Snapshot | undefined;
    let startedLeft: string | undefined;
    // 40 cm apart at 1.2 m/s, and ESPHome sending a reading once a second: at
    // the crossing each is nearer the other's last spot than their own.
    for (let i = 0; i <= 3; i++) {
      const a = { x: 5000 + i * 1200, y: 2000 };
      const b = { x: 8600 - i * 1200, y: 2400 };
      s = e.step({ ts: i * 1000, phones, radars: frames({ living: [a, b] }) });
      if (i === 1) startedLeft = s.tracks.find((tr) => tr.personId && tr.position.x < 6500)?.personId ?? undefined;
    }
    expect(startedLeft).toBeDefined();
    expect(trackOf(s!, `person:${startedLeft}`)!.position.x).toBeGreaterThan(7500);
  });

  it("doesn't give a still person's name to a dog that was about while the radar still saw them", () => {
    const e = engine();
    const sofa = { x: 8200, y: 3000 };
    let s: Snapshot | undefined;
    let t = 0;
    // Juan on the sofa with the dog lying at the door; the radar loses Juan after 5 s.
    for (; t <= 10_000; t += 500) {
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [...(t < 5000 ? [sofa] : []), { x: 4500, y: 1500 }] }) });
    }
    expect(trackOf(s!, "person:juan")?.held).toBe(true);
    // The dog comes and lies down right by the sofa.
    for (let x = 4500; x <= 7400; x += 300) {
      t += 300;
      s = e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: [{ x, y: 2500 }] }) });
    }
    expect(trackOf(s!, "person:juan")).toMatchObject({ held: true });
    expect(s!.tracks.filter((tr) => tr.personId === null)).toHaveLength(1);
  });

  it("gives a still person's name back to them, not the dog, when the radar misses the dog just as they get up", () => {
    const e = engine();
    const sofa = { x: 8200, y: 3000 };
    let s: Snapshot | undefined;
    let t = 0;
    const living = (...seen: Point[]) => e.step({ ts: t, phones: [phone("juan", "living")], radars: frames({ living: seen }) });
    // Juan on the sofa, the dog by the door; the radar loses Juan after 5 s.
    for (; t <= 10_000; t += 300) s = living(...(t < 5000 ? [sofa] : []), { x: 4500, y: 1500 });
    expect(trackOf(s!, "person:juan")?.held).toBe(true);
    // The dog trots towards the sofa, 1 m a second.
    let dog = { x: 4500, y: 1500 };
    const trot = () => (dog = { x: dog.x + 300, y: dog.y + 60 });
    while (dog.x < 7100) {
      t += 300;
      s = living(trot());
    }
    // Juan gets up just as the radar misses the dog for a reading…
    t += 300;
    trot();
    s = living({ x: 8150, y: 2950 });
    // …and walks off to the left while the dog carries on past the sofa.
    let juan = { x: 8150, y: 2950 };
    for (let i = 0; i < 8; i++) {
      t += 300;
      juan = { x: juan.x - 150, y: juan.y + 100 };
      dog = { x: dog.x + 150, y: dog.y + 150 };
      s = living(dog, juan);
    }
    const named = trackOf(s!, "person:juan")!;
    expect(named.held).toBeUndefined();
    expect(distance(named.position, juan)).toBeLessThan(400);
    const unknown = s!.tracks.filter((tr) => tr.personId === null);
    expect(unknown).toHaveLength(1);
    expect(distance(unknown[0]!.position, dog)).toBeLessThan(400);
  });

  it("gives two people in one room a body each", () => {
    const e = engine();
    const phones = [phone("juan", "living"), phone("guest", "living")];
    let s = e.step({ ts: 0, phones, radars: frames({ living: [{ x: 5000, y: 1000 }, { x: 8000, y: 3000 }] }) });
    s = e.step({ ts: 500, phones, radars: frames({ living: [{ x: 5000, y: 1000 }, { x: 8000, y: 3000 }] }) });
    const juan = trackOf(s, "person:juan")!;
    const guest = trackOf(s, "person:guest")!;
    expect(juan.source).toBe("phone+radar");
    expect(guest.source).toBe("phone+radar");
    expect(distance(juan.position, guest.position)).toBeGreaterThan(2000);
    expect(s.tracks.filter((tr) => tr.personId === null)).toHaveLength(0);
  });

  it("counts a reading Home Assistant still holds only once", () => {
    const e = engine();
    const at = { x: 6500, y: 2000 };
    const stale = (updatedAt: number) => frames({ living: [at] }).map((f) => ({ ...f, updatedAt }));
    // A one-off ghost reading that Home Assistant keeps showing is read three times.
    for (const ts of [0, 200, 400]) expect(e.step({ ts, phones: [], radars: stale(0) }).tracks).toHaveLength(0);
    // A new reading of it: now it has really been seen twice.
    expect(e.step({ ts: 600, phones: [], radars: stale(550) }).tracks).toHaveLength(1);
  });

  it("says when it next needs a step: to hide an unknown dot or expire a lost body", () => {
    const e = engine();
    expect(e.nextWakeAt()).toBeNull();
    e.step({ ts: 1000, phones: [], radars: frames({ living: [{ x: 6500, y: 2000 }] }) });
    expect(e.nextWakeAt()).toBe(1000 + DEFAULT_FUSION.coastMs + 1);
    // Seen twice, it shows as unknown: hide it a second after the radar loses it.
    e.step({ ts: 1250, phones: [], radars: frames({ living: [{ x: 6500, y: 2000 }] }) });
    expect(e.nextWakeAt()).toBe(1250 + DEFAULT_FUSION.unknownShowMs + 1);
    expect(e.step({ ts: 1250 + DEFAULT_FUSION.unknownShowMs + 1, phones: [], radars: frames({}) }).tracks).toHaveLength(0);
    expect(e.nextWakeAt()).toBe(1250 + DEFAULT_FUSION.coastMs + 1);
  });

  it("leaves people whose phone isn't in a room off the map", () => {
    const e = engine();
    const s = e.step({ ts: 0, phones: [phone("juan", null)], radars: frames({}) });
    expect(s.tracks).toHaveLength(0);
  });
});

describe("smoothing", () => {
  it("ignores jitter under the deadband, glides towards real moves, and takes big jumps at once", () => {
    const start = smoothPosition(undefined, { x: 0, y: 0 }, 0);
    expect(smoothPosition(start, { x: 100, y: 0 }, 200).position).toEqual({ x: 0, y: 0 });
    const moved = smoothPosition(start, { x: 1000, y: 0 }, 300).position;
    expect(moved.x).toBeGreaterThan(500);
    expect(moved.x).toBeLessThan(1000);
    // The same move arriving in two steps ends up about as far.
    const half = smoothPosition(start, { x: 1000, y: 0 }, 150);
    const twoSteps = smoothPosition(half, { x: 1000, y: 0 }, 300).position;
    expect(Math.abs(twoSteps.x - moved.x)).toBeLessThan(60);
    expect(smoothPosition(start, { x: 5000, y: 0 }, 10).position).toEqual({ x: 5000, y: 0 });
  });
});
