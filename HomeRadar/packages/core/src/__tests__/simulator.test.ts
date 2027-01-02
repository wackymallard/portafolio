import { describe, expect, it } from "vitest";
import { sampleHouse } from "../fixtures/sampleHouse";
import { pointInPolygon, polygonBounds } from "../geometry";
import { addRectRoom, createEmptyFloor, setFloorImage } from "../plan/editor";
import { createHomeConfig, createPerson } from "../plan/people";
import { roomCentre } from "../plan/queries";
import { createSimulator, pickSimulationFloor, RADAR_DROP_AFTER_MS } from "../simulator";
import type { Snapshot } from "../plan/presence";

function run(seed: number, minutes: number) {
  const sim = createSimulator({ config: sampleHouse, seed, startTime: 1_000_000 });
  const snapshots: Snapshot[] = [];
  for (let t = 0; t < minutes * 60_000; t += 250) snapshots.push(sim.step(250));
  return snapshots;
}

describe("simulator", () => {
  it("is repeatable for a seed", () => {
    expect(run(3, 1)).toEqual(run(3, 1));
    expect(run(3, 1)).not.toEqual(run(4, 1));
  });

  it("simulates the main floor and every household member", () => {
    const first = run(1, 0.01)[0]!;
    expect(pickSimulationFloor(sampleHouse)?.id).toBe("ground");
    const people = first.tracks.filter((t) => t.personId);
    expect(people.map((t) => t.personId).sort()).toEqual(["alex", "robin"]);
    expect(people.every((t) => t.floorId === "ground")).toBe(true);
  });

  it("keeps everyone on a floor and in a room", () => {
    for (const snapshot of run(5, 10)) {
      for (const track of snapshot.tracks) {
        const floor = sampleHouse.floors.find((f) => f.id === track.floorId)!;
        expect(track.position.x).toBeGreaterThan(-200);
        expect(track.position.x).toBeLessThan(floor.widthMm + 200);
        expect(track.position.y).toBeGreaterThan(-200);
        expect(track.position.y).toBeLessThan(floor.heightMm + 200);
        expect(floor.rooms.some((r) => r.id === track.roomId)).toBe(true);
      }
    }
  });

  it("takes people up and down the stairs, and phones and radars follow", () => {
    const sim = createSimulator({ config: sampleHouse, seed: 4, startTime: 0 });
    const floorsSeen = new Set<string>();
    let changes = 0;
    let last = new Map<string, string>();
    let radarUpstairs = 0;
    let phoneUpstairs = 0;
    for (let t = 0; t < 30 * 60_000; t += 250) {
      const snapshot = sim.step(250);
      const now = new Map<string, string>();
      for (const track of snapshot.tracks) {
        if (!track.personId) {
          // Visitors stay on the floor they came in on.
          expect(track.floorId).toBe("ground");
          continue;
        }
        floorsSeen.add(track.floorId);
        now.set(track.personId, `${track.floorId}/${track.roomId}`);
        const before = last.get(track.personId);
        if (before && before.split("/")[0] !== track.floorId) {
          changes += 1;
          // Off the stairs on one floor, onto them on the other.
          expect([before.split("/")[1], track.roomId].sort()).toEqual(["hallway", "landing"]);
        }
      }
      last = now;
      const raw = sim.raw();
      if (raw.phones.some((p) => p.floorId === "upstairs")) phoneUpstairs += 1;
      const upstairsRadars = new Set(sampleHouse.floors.find((f) => f.id === "upstairs")!.sensors.map((s) => s.entityPrefix));
      if (raw.radars.some((r) => upstairsRadars.has(r.id) && r.targets.length > 0)) radarUpstairs += 1;
    }
    expect(floorsSeen).toEqual(new Set(["ground", "upstairs"]));
    expect(changes).toBeGreaterThanOrEqual(2);
    expect(phoneUpstairs).toBeGreaterThan(0);
    expect(radarUpstairs).toBeGreaterThan(0);
    expect(sim.floorId).toBe("ground");
  });

  it("can keep everyone on one floor", () => {
    const sim = createSimulator({ config: sampleHouse, seed: 4, allFloors: false });
    for (let t = 0; t < 20 * 60_000; t += 1000) {
      expect(sim.step(1000).tracks.every((track) => track.floorId === "ground")).toBe(true);
    }
  });

  it("shows a resting person as phone only, at the room centre", () => {
    const phoneOnly = run(2, 30)
      .flatMap((s) => s.tracks)
      .filter((t) => t.source === "phone");
    expect(phoneOnly.length).toBeGreaterThan(0);
    for (const track of phoneOnly) {
      const floor = sampleHouse.floors.find((f) => f.id === track.floorId)!;
      const room = floor.rooms.find((r) => r.id === track.roomId)!;
      expect(track.position).toEqual(roomCentre(room));
      expect(track.personId).not.toBeNull();
      expect(track.motion.state).toBe("still");
    }
    expect(RADAR_DROP_AFTER_MS).toBeGreaterThan(0);
  });

  it("brings in an unknown visitor who is radar only", () => {
    const visitors = run(1, 10)
      .flatMap((s) => s.tracks)
      .filter((t) => t.personId === null);
    expect(visitors.length).toBeGreaterThan(0);
    expect(visitors.every((t) => t.source === "radar" && t.id.startsWith("unknown:"))).toBe(true);
  });

  it("reports both walking and still", () => {
    const states = new Set(run(6, 10).flatMap((s) => s.tracks.map((t) => t.motion.state)));
    expect(states).toEqual(new Set(["walking", "still"]));
  });

  it("works on a plan drawn over an uploaded image", () => {
    let floor = setFloorImage(createEmptyFloor("main", "Main", 0), { uri: "x", widthPx: 1000, heightPx: 800 }, 10);
    floor = addRectRoom(floor, { x: 0, y: 0, width: 5000, height: 4000 }, "Living room").floor;
    floor = addRectRoom(floor, { x: 5100, y: 0, width: 4000, height: 4000 }, "Kitchen").floor;
    const config = createHomeConfig("My house", [createPerson("Juan", 0)], [floor]);
    const sim = createSimulator({ config, seed: 9, visitor: false });
    const rooms = new Set<string>();
    for (let t = 0; t < 10 * 60_000; t += 250) {
      const snapshot = sim.step(250);
      expect(snapshot.tracks).toHaveLength(1);
      const track = snapshot.tracks[0]!;
      expect(track.personId).toBe("juan");
      const bounds = polygonBounds(floor.rooms.find((r) => r.id === track.roomId)!.polygon);
      expect(track.position.x).toBeGreaterThan(bounds.x - 400);
      expect(track.position.x).toBeLessThan(bounds.x + bounds.width + 400);
      rooms.add(track.roomId!);
    }
    expect(rooms).toEqual(new Set(["living-room", "kitchen"]));
  });

  it("returns no tracks when no floor has rooms", () => {
    const config = createHomeConfig("Empty", [createPerson("Juan", 0)]);
    const sim = createSimulator({ config });
    expect(sim.floorId).toBeNull();
    expect(sim.step(1000)).toEqual({ ts: 1000, tracks: [] });
  });

  it("keeps people out of walls by routing through doorways", () => {
    // Every simulated true position between rooms passes doorways, so each
    // reported position should be inside some room (allowing for noise).
    const ground = sampleHouse.floors.find((f) => f.id === "ground")!;
    const config = { ...sampleHouse, floors: [ground] };
    const sim = createSimulator({ config, seed: 11, radarNoiseMm: 0, visitor: false });
    for (let t = 0; t < 5 * 60_000; t += 250) {
      for (const track of sim.step(250).tracks) {
        const inside = ground.rooms.some((r) => pointInPolygon(track.position, r.polygon));
        const onWall = ground.rooms.some((r) => {
          const b = polygonBounds(r.polygon);
          return (
            track.position.x >= b.x - 1 &&
            track.position.x <= b.x + b.width + 1 &&
            track.position.y >= b.y - 1 &&
            track.position.y <= b.y + b.height + 1
          );
        });
        expect(inside || onWall).toBe(true);
      }
    }
  });
});
