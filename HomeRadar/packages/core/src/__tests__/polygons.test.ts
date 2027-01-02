import { describe, expect, it } from "vitest";
import {
  pointInPolygon,
  polygonCentroid,
  polygonIsConvex,
  polygonIsSimple,
  rectToPolygon,
  segmentInsidePolygon,
  segmentsIntersect,
  visualCentre,
  type Point,
} from "../geometry";
import {
  addPolygonRoom,
  addRectRoom,
  cleanPolygon,
  createEmptyFloor,
  insertRoomCorner,
  isRectRoom,
  moveRoom,
  moveRoomCorner,
  removeRoomCorner,
  resizeDrawnFloor,
  setRectRoomSize,
  setFloorImage,
  startDrawnFloor,
} from "../plan/editor";
import { roomCentre } from "../plan/queries";
import { buildRoomGraph, findDoorways, findRoute } from "../plan/routing";
import { snapPoint } from "../plan/snap";
import { keepInsideRooms } from "../simulator";
import type { Floor } from "../plan/types";

// An L: 6 m wide along the top, 3 m wide down the left side.
const L: Point[] = [
  { x: 0, y: 0 },
  { x: 6000, y: 0 },
  { x: 6000, y: 3000 },
  { x: 3000, y: 3000 },
  { x: 3000, y: 6000 },
  { x: 0, y: 6000 },
];

const drawn = (): Floor => startDrawnFloor(createEmptyFloor("main", "Main", 0), 12_000, 9_000);

describe("polygon geometry", () => {
  it("tells simple outlines from crossed ones", () => {
    expect(polygonIsSimple(L)).toBe(true);
    const bowtie = [
      { x: 0, y: 0 },
      { x: 2000, y: 2000 },
      { x: 2000, y: 0 },
      { x: 0, y: 2000 },
    ];
    expect(polygonIsSimple(bowtie)).toBe(false);
    expect(polygonIsSimple([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(false);
    // Folding back along itself is not simple either.
    expect(polygonIsSimple([{ x: 0, y: 0 }, { x: 2000, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 1000 }])).toBe(false);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 2, y: 0 })).toBe(true);
    expect(segmentsIntersect({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 })).toBe(false);
  });

  it("finds a centre inside an L-shaped room", () => {
    expect(polygonIsConvex(L)).toBe(false);
    const c = visualCentre(L);
    expect(pointInPolygon(c, L)).toBe(true);
    // The centroid of this L is close to the inner corner; the visual centre sits well inside an arm.
    const centroid = polygonCentroid(L);
    expect(Math.min(Math.abs(c.x - 3000), Math.abs(c.y - 3000))).toBeGreaterThan(Math.min(Math.abs(centroid.x - 3000), Math.abs(centroid.y - 3000)));
    // Rectangles keep their plain centre.
    expect(roomCentre({ id: "r", name: "R", polygon: rectToPolygon({ x: 0, y: 0, width: 4000, height: 2000 }) })).toEqual({ x: 2000, y: 1000 });
    expect(pointInPolygon(roomCentre({ id: "l", name: "L", polygon: L }), L)).toBe(true);
  });

  it("knows when a straight walk leaves the room", () => {
    expect(segmentInsidePolygon({ x: 500, y: 5500 }, { x: 500, y: 500 }, L)).toBe(true);
    expect(segmentInsidePolygon({ x: 5500, y: 500 }, { x: 1500, y: 5500 }, L)).toBe(false);
  });

  it("cleans outlines: no repeated corners, clockwise", () => {
    const anticlockwise = [...L].reverse();
    const cleaned = cleanPolygon([...anticlockwise, anticlockwise[0]!, anticlockwise[0]!]);
    expect(cleaned).toHaveLength(6);
    expect(cleaned).toContainEqual({ x: 6000, y: 0 });
  });
});

describe("rooms of any shape", () => {
  it("adds an L-shaped room and edits its corners", () => {
    let { floor, room } = addPolygonRoom(drawn(), L, "Kitchen");
    expect(room.polygon).toHaveLength(6);
    floor = moveRoomCorner(floor, room.id, 2, { x: 6500, y: 3000 });
    expect(floor.rooms[0]!.polygon[2]).toEqual({ x: 6500, y: 3000 });
    floor = insertRoomCorner(floor, room.id, 0);
    expect(floor.rooms[0]!.polygon[1]).toEqual({ x: 3000, y: 0 });
    floor = removeRoomCorner(floor, room.id, 1);
    expect(floor.rooms[0]!.polygon).toHaveLength(6);
  });

  it("refuses outlines that cross, are tiny or have too few corners", () => {
    const base = drawn();
    expect(() => addPolygonRoom(base, [{ x: 0, y: 0 }, { x: 2000, y: 2000 }, { x: 2000, y: 0 }, { x: 0, y: 2000 }], "X")).toThrow(/cross/);
    expect(() => addPolygonRoom(base, [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }], "X")).toThrow(/too small/);
    expect(() => addPolygonRoom(base, [{ x: 0, y: 0 }, { x: 3000, y: 0 }], "X")).toThrow(/three corners/);
    const { floor, room } = addPolygonRoom(base, rectToPolygon({ x: 0, y: 0, width: 3000, height: 3000 }), "R");
    expect(() => removeRoomCorner(removeRoomCorner(floor, room.id, 0), room.id, 0)).toThrow(/three corners/);
    // Dragging a corner across the opposite wall would cross it.
    expect(() => moveRoomCorner(floor, room.id, 1, { x: -100, y: 4000 })).toThrow();
  });

  it("keeps corners on the floor", () => {
    const { floor, room } = addPolygonRoom(drawn(), L, "Kitchen");
    const moved = moveRoomCorner(floor, room.id, 1, { x: 99_000, y: -50 });
    expect(moved.rooms[0]!.polygon[1]).toEqual({ x: 12_000, y: 0 });
  });

  it("moves a room with its radars, but not off the floor", () => {
    let { floor, room } = addRectRoom(drawn(), { x: 1000, y: 1000, width: 3000, height: 3000 }, "Office");
    floor = { ...floor, sensors: [{ id: "s", roomId: room.id, entityPrefix: "sensor.s", pose: { x: 1040, y: 2000, rotationDeg: 0 }, flipX: false, rangeMm: 6000, fovDeg: 120 }] };
    const moved = moveRoom(floor, room.id, 500, -5000);
    expect(moved.rooms[0]!.polygon[0]).toEqual({ x: 1500, y: 0 });
    expect(moved.sensors[0]!.pose).toEqual({ x: 1540, y: 1000, rotationDeg: 0 });
  });

  it("sets the exact size of a rectangular room", () => {
    const { floor, room } = addRectRoom(drawn(), { x: 0, y: 0, width: 3000, height: 3000 }, "Office");
    expect(isRectRoom(room)).toBe(true);
    const sized = setRectRoomSize(floor, room.id, 3657.6, 3048);
    expect(sized.rooms[0]!.polygon[2]).toEqual({ x: 3657.6, y: 3048 });
    expect(() => setRectRoomSize(floor, room.id, 20_000, 3000)).toThrow(/bigger/);
    const l = addPolygonRoom(drawn(), L, "L");
    expect(isRectRoom(l.room)).toBe(false);
    expect(() => setRectRoomSize(l.floor, l.room.id, 3000, 3000)).toThrow(/rectangular/);
  });
});

describe("floors drawn without a picture", () => {
  it("starts with a size and can grow, but not shrink past its rooms", () => {
    const floor = addRectRoom(drawn(), { x: 0, y: 0, width: 10_000, height: 3000 }, "Long").floor;
    expect(floor.drawn).toBe(true);
    expect(resizeDrawnFloor(floor, 15_000, 9_000).widthMm).toBe(15_000);
    expect(() => resizeDrawnFloor(floor, 8_000, 9_000)).toThrow(/outside the floor/);
    expect(() => startDrawnFloor(createEmptyFloor("x", "X", 0), 100, 9_000)).toThrow(/between/);
  });

  it("stops being a drawn floor once a picture goes under it", () => {
    const withImage = setFloorImage(drawn(), { uri: "file:///p.png", widthPx: 1000, heightPx: 800 }, 10);
    expect(withImage.drawn).toBeUndefined();
  });
});

describe("snapping", () => {
  const floor = addRectRoom(drawn(), { x: 0, y: 0, width: 4000, height: 3000 }, "Kitchen").floor;
  const opts = { toleranceMm: 200, gridMm: 152.4 };

  it("sticks to another room's corner", () => {
    expect(snapPoint(floor, { x: 4100, y: 2900 }, opts)).toMatchObject({ point: { x: 4000, y: 3000 }, kind: "corner" });
  });

  it("sticks to a wall", () => {
    const r = snapPoint(floor, { x: 4120, y: 1500 }, opts);
    expect(r.kind).toBe("wall");
    expect(r.point.x).toBe(4000);
  });

  it("slides along a straight wall to the grid, so sizes come out in whole steps", () => {
    // The floor's right edge, a finger's width off the 6 in step.
    const r = snapPoint(floor, { x: 11_950, y: 3_680 }, opts);
    expect(r.kind).toBe("wall");
    expect(r.point.x).toBe(12_000);
    expect(r.point.y).toBeCloseTo(152.4 * 24, 5);
    // Without a grid (tracing a picture) it stays where the finger is along the wall.
    expect(snapPoint(floor, { x: 11_950, y: 3_680 }, { toleranceMm: 200 }).point).toEqual({ x: 12_000, y: 3_680 });
  });

  it("can ignore the floor's own outline (the edge of a traced picture)", () => {
    expect(snapPoint(floor, { x: 11_950, y: 8_950 }, opts).kind).toBe("corner");
    expect(snapPoint(floor, { x: 11_950, y: 8_950 }, { toleranceMm: 200, floorEdges: false })).toMatchObject({
      kind: "free",
      point: { x: 11_950, y: 8_950 },
    });
  });

  it("lines up with the previous corner, else lands on the grid", () => {
    const r = snapPoint(floor, { x: 7100, y: 5080 }, { ...opts, alignWith: [{ x: 9000, y: 5000 }] });
    expect(r.kind).toBe("align");
    expect(r.point.y).toBe(5000);
    expect(r.point.x).toBeCloseTo(152.4 * 47, 5);
    expect(snapPoint(floor, { x: 7100, y: 6100 }, opts)).toMatchObject({ kind: "grid" });
    expect(snapPoint(floor, { x: 7100, y: 6100 }, { toleranceMm: 200 })).toMatchObject({ kind: "free", point: { x: 7100, y: 6100 } });
  });

  it("ignores the room being edited", () => {
    const id = floor.rooms[0]!.id;
    expect(snapPoint(floor, { x: 4100, y: 2900 }, { ...opts, excludeRoomId: id }).kind).not.toBe("corner");
  });
});

describe("doorways between rooms of any shape", () => {
  it("connects an L-shaped room to the room tucked into its corner", () => {
    let floor = addPolygonRoom(drawn(), L, "Living room").floor;
    floor = addRectRoom(floor, { x: 3000, y: 3000, width: 3000, height: 3000 }, "Office").floor;
    floor = addRectRoom(floor, { x: 6000, y: 0, width: 3000, height: 3000 }, "Kitchen").floor;
    // Kitchen and office only touch at a corner, so the way between them is through the living room.
    const doorways = findDoorways(floor);
    expect(doorways.map((d) => [d.a, d.b].sort().join("+")).sort()).toEqual(["kitchen+living-room", "living-room+office"]);
    const graph = buildRoomGraph(floor);
    expect(findRoute(graph, "kitchen", "office")).toHaveLength(2);
  });

  it("keeps simulated walks inside an L-shaped room", () => {
    const floor = addPolygonRoom(drawn(), L, "Living room").floor;
    // Straight from the end of one arm to the end of the other would cut across the corner it wraps around.
    const path = keepInsideRooms(floor, { x: 5500, y: 2500 }, [{ x: 2500, y: 5500 }]);
    expect(path).toHaveLength(2);
    expect(segmentInsidePolygon({ x: 5500, y: 2500 }, path[0]!, L, 1)).toBe(true);
    expect(segmentInsidePolygon(path[0]!, path[1]!, L, 1)).toBe(true);
  });
});
