import { describe, expect, it } from "vitest";
import { radarToFloor } from "@homeradar/core";
import { HOUSE_FT, RADAR_LOSES_STILL_AFTER_S, SAMPLE_RADARS, dogWhereabouts, juanAt, juanWhereabouts, radarReading, roomAt, sampleRadarSensor, toMm } from "./sampleHome";

describe("the sample house", () => {
  const seconds = Array.from({ length: 2400 }, (_, i) => i * 0.25);

  it("Juan walks through every tracked room and never leaves the house", () => {
    const visited = new Set<string>();
    for (const t of seconds) {
      const at = juanAt(t);
      expect(at.x).toBeGreaterThan(0);
      expect(at.y).toBeGreaterThan(0);
      expect(at.x).toBeLessThan(HOUSE_FT.width);
      expect(at.y).toBeLessThan(HOUSE_FT.height);
      const room = roomAt(at);
      if (room?.areaId) visited.add(room.areaId);
      expect(room?.name).not.toBe("Bath");
    }
    expect([...visited].sort()).toEqual(["bedroom", "kitchen", "living_room", "office"]);
  });

  it("moves at walking pace", () => {
    for (let i = 1; i < seconds.length; i += 1) {
      const a = juanAt(seconds[i - 1]!);
      const b = juanAt(seconds[i]!);
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(1.5); // feet per quarter second
    }
  });

  it("each radar sees him in its room, where he really is", () => {
    const seen = new Map<string, number>();
    const noNoise = () => 0;
    for (const t of seconds) {
      const juan = juanAt(t);
      for (const radar of SAMPLE_RADARS) {
        const reading = radarReading(radar, juan, noNoise);
        if (!reading) continue;
        expect(roomAt(juan)?.areaId).toBe(radar.areaId);
        seen.set(radar.device, (seen.get(radar.device) ?? 0) + 1);
        // Back on the plan, the reading lands on Juan (rounding only).
        const back = radarToFloor(reading, sampleRadarSensor(radar));
        const truth = toMm(juan);
        expect(Math.hypot(back.x - truth.x, back.y - truth.y)).toBeLessThan(2);
        // In front of the radar, never behind the wall.
        expect(reading.y).toBeGreaterThan(0);
      }
    }
    expect([...seen.keys()].sort()).toEqual(SAMPLE_RADARS.map((r) => r.device).sort());
  });

  it("the dog stays in the living room, and Juan sits still long enough on the sofa for the radar to lose him", () => {
    let lostFor = 0;
    for (const t of seconds) {
      expect(roomAt(dogWhereabouts(t).at)?.areaId).toBe("living_room");
      const juan = juanWhereabouts(t);
      if (juan.stillFor >= RADAR_LOSES_STILL_AFTER_S) {
        lostFor += 0.25;
        expect(roomAt(juan.at)).not.toBeNull();
      }
    }
    // The sofa alone: 45 s, minus the seconds before the radar gives up.
    expect(lostFor).toBeGreaterThan(30);
  });
});
