import { describe, expect, it } from "vitest";
import { radarToFloor } from "@homeradar/core";
import {
  HOUSE_FT,
  RADAR_LOSES_STILL_AFTER_S,
  SAMPLE_RADARS,
  UPPER_FT,
  dogWhereabouts,
  juanWhereabouts,
  radarReading,
  roomAt,
  sampleRadarSensor,
  toMm,
} from "./sampleHome";

describe("the sample house", () => {
  const seconds = Array.from({ length: 4000 }, (_, i) => i * 0.25);

  it("Juan walks through every tracked room on both floors and never leaves the house", () => {
    const visited = new Set<string>();
    for (const t of seconds) {
      const { at, floor } = juanWhereabouts(t);
      const size = floor === "main" ? HOUSE_FT : UPPER_FT;
      expect(at.x).toBeGreaterThan(0);
      expect(at.y).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(size.width);
      expect(at.y).toBeLessThan(size.height);
      const room = roomAt(at, floor);
      if (room?.areaId) visited.add(room.areaId);
      expect(room?.name).not.toBe("Bath");
    }
    expect([...visited].sort()).toEqual(["bedroom", "guest_room", "kitchen", "living_room", "loft", "office"]);
  });

  it("moves at walking pace, and takes the stairs between floors", () => {
    let climbs = 0;
    for (let i = 1; i < seconds.length; i += 1) {
      const a = juanWhereabouts(seconds[i - 1]!);
      const b = juanWhereabouts(seconds[i]!);
      if (a.floor !== b.floor) {
        // Only ever on the stairs: the living room's corner and the loft's.
        expect(a.onStairs && b.onStairs).toBe(true);
        expect([roomAt(a.at, a.floor)?.areaId, roomAt(b.at, b.floor)?.areaId].sort()).toEqual(["living_room", "loft"]);
        climbs += 1;
        continue;
      }
      expect(Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y)).toBeLessThan(1.5); // feet per quarter second
    }
    expect(climbs).toBeGreaterThanOrEqual(2);
  });

  it("each radar sees him in its room, where he really is, and none on the stairs", () => {
    const seen = new Map<string, number>();
    const noNoise = () => 0;
    for (const t of seconds) {
      const juan = juanWhereabouts(t);
      for (const radar of SAMPLE_RADARS) {
        const reading = radarReading(radar, juan, noNoise);
        if (!reading) continue;
        expect(juan.onStairs).toBe(false);
        expect(juan.floor).toBe(radar.floor);
        expect(roomAt(juan.at, juan.floor)?.areaId).toBe(radar.areaId);
        seen.set(radar.device, (seen.get(radar.device) ?? 0) + 1);
        // Back on the plan, the reading lands on Juan (rounding only).
        const back = radarToFloor(reading, sampleRadarSensor(radar));
        const truth = toMm(juan.at);
        expect(Math.hypot(back.x - truth.x, back.y - truth.y)).toBeLessThan(2);
        // In front of the radar, never behind the wall.
        expect(reading.y).toBeGreaterThan(0);
      }
    }
    expect([...seen.keys()].sort()).toEqual(SAMPLE_RADARS.map((r) => r.device).sort());
  });

  it("the guest room has no radar: only his phone knows he's there", () => {
    let inGuestRoom = 0;
    for (const t of seconds) {
      const juan = juanWhereabouts(t);
      if (roomAt(juan.at, juan.floor)?.areaId !== "guest_room") continue;
      inGuestRoom += 0.25;
      expect(SAMPLE_RADARS.every((r) => radarReading(r, juan, () => 0) === null)).toBe(true);
    }
    // Long enough to count as a visit in the Activity tab (30 s).
    expect(inGuestRoom).toBeGreaterThan(40);
  });

  it("the dog stays in the living room, and Juan sits still long enough on the sofa for the radar to lose him", () => {
    let lostFor = 0;
    for (const t of seconds) {
      const dog = dogWhereabouts(t);
      expect(dog.floor).toBe("main");
      expect(roomAt(dog.at)?.areaId).toBe("living_room");
      const juan = juanWhereabouts(t);
      if (juan.stillFor >= RADAR_LOSES_STILL_AFTER_S) {
        lostFor += 0.25;
        expect(roomAt(juan.at, juan.floor)).not.toBeNull();
      }
    }
    // The sofa alone: 45 s, minus the seconds before the radar gives up (twice in 1000 s).
    expect(lostFor).toBeGreaterThan(30);
  });
});
