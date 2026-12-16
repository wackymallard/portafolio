import { describe, expect, it } from "vitest";
import { rectToPolygon } from "../geometry";
import { sampleHouse } from "../fixtures/sampleHouse";
import { createEmptyFloor } from "../plan/editor";
import { buildRoomGraph, findDoorways, findRoute } from "../plan/routing";
import type { Floor } from "../plan/types";

const ground = sampleHouse.floors.find((f) => f.id === "ground")!;

function floorWith(rooms: Array<[string, number, number, number, number]>): Floor {
  return {
    ...createEmptyFloor("f", "F", 0),
    rooms: rooms.map(([id, x, y, width, height]) => ({ id, name: id, polygon: rectToPolygon({ x, y, width, height }) })),
  };
}

describe("doorways", () => {
  it("puts a doorway in the middle of a shared wall", () => {
    const doorways = findDoorways(ground);
    const livingKitchen = doorways.find((d) => d.a === "living" && d.b === "kitchen");
    expect(livingKitchen?.at).toEqual({ x: 5200, y: 2100 });
    const hallwayEntry = doorways.find((d) => d.a === "hallway" && d.b === "entry");
    expect(hallwayEntry?.at).toEqual({ x: 10_700, y: 5800 });
  });

  it("does not connect rooms that only touch at a corner", () => {
    const floor = floorWith([
      ["a", 0, 0, 3000, 3000],
      ["b", 3000, 3000, 3000, 3000],
    ]);
    expect(findDoorways(floor)).toHaveLength(0);
  });

  it("does not connect rooms with a hallway between them", () => {
    const doorways = findDoorways(ground);
    expect(doorways.find((d) => d.a === "living" && d.b === "office")).toBeUndefined();
  });

  it("forgives small gaps and overlaps in hand-drawn rooms", () => {
    const floor = floorWith([
      ["a", 0, 0, 4000, 3000],
      ["b", 4180, 100, 3000, 3000], // 180 mm gap
      ["c", 0, 2900, 4000, 3000], // 100 mm overlap with a
    ]);
    const pairs = findDoorways(floor).map((d) => `${d.a}-${d.b}`);
    expect(pairs).toContain("a-b");
    expect(pairs).toContain("a-c");
  });

  it("ignores rooms too far apart", () => {
    const floor = floorWith([
      ["a", 0, 0, 3000, 3000],
      ["b", 4000, 0, 3000, 3000],
    ]);
    expect(findDoorways(floor)).toHaveLength(0);
    expect(findRoute(buildRoomGraph(floor), "a", "b")).toBeNull();
  });
});

describe("routes", () => {
  const graph = buildRoomGraph(ground);

  it("goes through the hallway from the living room to the entry", () => {
    const route = findRoute(graph, "living", "entry");
    expect(route).toEqual([
      { x: 2600, y: 4200 },
      { x: 10_700, y: 5800 },
    ]);
  });

  it("is empty within one room", () => {
    expect(findRoute(graph, "kitchen", "kitchen")).toEqual([]);
  });
});
