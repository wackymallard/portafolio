import { describe, expect, it } from "vitest";
import { rectToPolygon } from "../geometry";
import { addRectRoom, createEmptyFloor, startDrawnFloor } from "../plan/editor";
import { findPlacedRadar, placeRadar, radarIdFor, removeRadar, snapRadarToWall, updateRadar } from "../plan/radars";
import type { Floor, RadarSensor } from "../plan/types";
import { floorToRadar, inRadarView, placeFrameTargets, radarCoverage, radarToFloor } from "../transform";

const sensor = (x: number, y: number, rotationDeg: number, flipX = false): RadarSensor => ({
  id: "r",
  roomId: "kitchen",
  entityPrefix: "sensor.kitchen_radar",
  pose: { x, y, rotationDeg },
  flipX,
  rangeMm: 6000,
  fovDeg: 120,
});

function twoRooms(): Floor {
  let floor = startDrawnFloor(createEmptyFloor("main", "Main", 0), 12_000, 9_000);
  floor = addRectRoom(floor, { x: 0, y: 0, width: 4000, height: 4000 }, "Kitchen").floor;
  floor = addRectRoom(floor, { x: 4000, y: 0, width: 5000, height: 4000 }, "Living Room").floor;
  return floor;
}

describe("radar to plan", () => {
  it("puts a target straight ahead along the facing direction", () => {
    // On the left wall facing right (+x): 2 m ahead is 2 m to the right.
    expect(radarToFloor({ x: 0, y: 2000 }, sensor(0, 1500, 0))).toEqual({ x: 2000, y: 1500 });
    // On the top wall facing down (90°).
    const p = radarToFloor({ x: 0, y: 2000 }, sensor(1500, 0, 90));
    expect(p.x).toBeCloseTo(1500);
    expect(p.y).toBeCloseTo(2000);
  });

  it("puts +x on the radar's right as it looks into the room", () => {
    // Facing down the screen (south), the radar's right hand is west (−x).
    const p = radarToFloor({ x: 1000, y: 2000 }, sensor(1500, 0, 90));
    expect(p.x).toBeCloseTo(500);
    expect(p.y).toBeCloseTo(2000);
    // Mirrored for a radar mounted upside down.
    const q = radarToFloor({ x: 1000, y: 2000 }, sensor(1500, 0, 90, true));
    expect(q.x).toBeCloseTo(2500);
  });

  it("treats a negative distance as ahead (some firmware reports y < 0)", () => {
    expect(radarToFloor({ x: 0, y: -2000 }, sensor(0, 1500, 0))).toEqual({ x: 2000, y: 1500 });
  });

  it("round-trips through floorToRadar at any angle", () => {
    for (const rotation of [0, 37, 90, 180, 251, 315]) {
      for (const flip of [false, true]) {
        const s = sensor(3000, 2000, rotation, flip);
        const target = { x: -830, y: 2410 };
        const back = floorToRadar(radarToFloor(target, s), s);
        expect(back.x).toBeCloseTo(target.x, 6);
        expect(back.y).toBeCloseTo(target.y, 6);
      }
    }
  });

  it("knows what the radar can see", () => {
    const s = sensor(0, 1500, 0);
    expect(inRadarView({ x: 3000, y: 1500 }, s)).toBe(true);
    expect(inRadarView({ x: 3000, y: 6500 }, s)).toBe(true); // 59° off centre, 5.8 m away: just inside
    expect(inRadarView({ x: 2000, y: 6000 }, s)).toBe(false); // 66° off centre: outside the 120° fan
    expect(inRadarView({ x: 7000, y: 1500 }, s)).toBe(false); // beyond 6 m
    expect(inRadarView({ x: -1000, y: 1500 }, s)).toBe(false); // behind
    const fan = radarCoverage(s, 12);
    expect(fan).toHaveLength(14);
    expect(fan[0]).toEqual({ x: 0, y: 1500 });
  });

  it("places a frame's targets and skips an offline radar", () => {
    const frame = { id: "sensor.kitchen_radar", available: true, updatedAt: 1, targets: [{ index: 1, x: 0, y: 1000 }] };
    expect(placeFrameTargets(frame, sensor(0, 1500, 0))[0]!.at).toEqual({ x: 1000, y: 1500 });
    expect(placeFrameTargets({ ...frame, available: false }, sensor(0, 1500, 0))).toEqual([]);
  });
});

describe("placing radars", () => {
  it("sticks a dropped radar to the nearest wall, facing into the room", () => {
    const floor = twoRooms();
    const onLeftWall = snapRadarToWall(floor, { x: 300, y: 2000 });
    expect(onLeftWall).toMatchObject({ roomId: "kitchen", onWall: true });
    expect(onLeftWall.pose.x).toBeCloseTo(40);
    expect(onLeftWall.pose.rotationDeg).toBe(0);

    // The shared wall: it faces into the room it was dropped in.
    const fromLiving = snapRadarToWall(floor, { x: 4200, y: 2000 });
    expect(fromLiving.roomId).toBe("living-room");
    expect(fromLiving.pose.rotationDeg).toBe(0);
    const fromKitchen = snapRadarToWall(floor, { x: 3800, y: 2000 });
    expect(fromKitchen.roomId).toBe("kitchen");
    expect(fromKitchen.pose.rotationDeg).toBe(180);

    const bottom = snapRadarToWall(floor, { x: 6000, y: 3700 });
    expect(bottom.pose.rotationDeg).toBe(270);
  });

  it("faces the middle of the room when dropped far from any wall", () => {
    const floor = twoRooms();
    const middle = snapRadarToWall(floor, { x: 6500, y: 2000 }, 500);
    expect(middle.onWall).toBe(false);
    expect(middle.roomId).toBe("living-room");
  });

  it("puts a radar on one floor only and remembers its settings", () => {
    const main = twoRooms();
    const upper = addRectRoom(startDrawnFloor(createEmptyFloor("upper", "Upper", 1), 12_000, 9_000), { x: 0, y: 0, width: 4000, height: 4000 }, "Bedroom").floor;
    let floors = placeRadar([main, upper], "main", "sensor.kitchen_radar", { x: 40, y: 2000, rotationDeg: 0 });
    expect(findPlacedRadar(floors, "sensor.kitchen_radar")?.sensor).toMatchObject({ id: "kitchen-radar", roomId: "kitchen", rangeMm: 6000, fovDeg: 120 });
    floors = floors.map((f) => (f.id === "main" ? updateRadar(f, "kitchen-radar", { flipX: true }) : f));
    floors = placeRadar(floors, "upper", "sensor.kitchen_radar", { x: 2000, y: 40, rotationDeg: 450 });
    expect(floors[0]!.sensors).toHaveLength(0);
    expect(floors[1]!.sensors[0]).toMatchObject({ roomId: "bedroom", flipX: true, pose: { rotationDeg: 90 } });
    expect(removeRadar(floors[1]!, "kitchen-radar").sensors).toHaveLength(0);
    expect(radarIdFor("sensor.living_room_radar")).toBe("living-room-radar");
  });

  it("moves a radar into the room it is dragged to", () => {
    const floors = placeRadar([twoRooms()], "main", "sensor.kitchen_radar", { x: 40, y: 2000, rotationDeg: 0 });
    const moved = updateRadar(floors[0]!, "kitchen-radar", { pose: { x: 8960, y: 2000, rotationDeg: 180 } });
    expect(moved.sensors[0]!.roomId).toBe("living-room");
  });

  it("needs rooms first", () => {
    const empty = startDrawnFloor(createEmptyFloor("main", "Main", 0), 12_000, 9_000);
    expect(() => placeRadar([empty], "main", "sensor.x", { x: 0, y: 0, rotationDeg: 0 })).toThrow(/rooms first/);
    expect(rectToPolygon({ x: 0, y: 0, width: 1, height: 1 })).toHaveLength(4);
  });
});
