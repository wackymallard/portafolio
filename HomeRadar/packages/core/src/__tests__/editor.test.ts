import { describe, expect, it } from "vitest";
import {
  addRectRoom,
  calibrateScale,
  createEmptyFloor,
  guessMmPerPx,
  linkRoomToArea,
  parseMetres,
  PlanEditError,
  removeRoom,
  renameRoom,
  rescaleFloor,
  setFloorImage,
  slugify,
  suggestRoomName,
  uniqueId,
} from "../plan/editor";
import { polygonBounds } from "../geometry";

const image = { uri: "file:///plan.png", widthPx: 2000, heightPx: 1500 };

describe("calibration", () => {
  it("turns a wall of known length into millimetres per pixel", () => {
    // 400 px wall that is 4 m long -> 10 mm per pixel
    expect(calibrateScale({ x: 100, y: 100 }, { x: 500, y: 100 }, 4000)).toBe(10);
    // works on diagonals too
    expect(calibrateScale({ x: 0, y: 0 }, { x: 300, y: 400 }, 1000)).toBe(2);
  });

  it("rejects pins that are too close or a missing length", () => {
    expect(() => calibrateScale({ x: 0, y: 0 }, { x: 5, y: 5 }, 3000)).toThrow(PlanEditError);
    expect(() => calibrateScale({ x: 0, y: 0 }, { x: 500, y: 0 }, 0)).toThrow(/length/);
    expect(() => calibrateScale({ x: 0, y: 0 }, { x: 500, y: 0 }, Number.NaN)).toThrow(/length/);
  });

  it("parses metres the way people type them", () => {
    expect(parseMetres("3.6")).toBe(3600);
    expect(parseMetres("3,6")).toBe(3600);
    expect(parseMetres(" 4 m")).toBe(4000);
    expect(parseMetres("12")).toBe(12_000);
    expect(parseMetres("abc")).toBeNaN();
    expect(parseMetres("")).toBeNaN();
  });

  it("sizes the floor from the image and scale", () => {
    const floor = setFloorImage(createEmptyFloor("main", "Main", 0), image, 6);
    expect(floor.widthMm).toBe(12_000);
    expect(floor.heightMm).toBe(9_000);
    expect(floor.image?.mmPerPx).toBe(6);
    expect(floor.image?.calibrated).toBe(true);
  });

  it("guesses a starting scale and marks it uncalibrated", () => {
    const floor = setFloorImage(createEmptyFloor("main", "Main", 0), image, guessMmPerPx(2000, 1500), false);
    expect(floor.widthMm).toBe(15_000);
    expect(floor.image?.calibrated).toBe(false);
    expect(rescaleFloor(floor, 4).image?.calibrated).toBe(true);
  });

  it("keeps rooms over the same pixels when the scale changes", () => {
    let floor = setFloorImage(createEmptyFloor("main", "Main", 0), image, 5);
    floor = addRectRoom(floor, { x: 1000, y: 1000, width: 2000, height: 1500 }, "Kitchen").floor;
    const rescaled = rescaleFloor(floor, 10);
    expect(rescaled.widthMm).toBe(20_000);
    // 1000 mm at 5 mm/px was pixel 200; at 10 mm/px pixel 200 is 2000 mm
    expect(polygonBounds(rescaled.rooms[0]!.polygon)).toEqual({ x: 2000, y: 2000, width: 4000, height: 3000 });
  });

  it("refuses to rescale a floor without an image", () => {
    expect(() => rescaleFloor(createEmptyFloor("b", "Basement", -1), 3)).toThrow(PlanEditError);
  });
});

describe("rooms", () => {
  const base = setFloorImage(createEmptyFloor("main", "Main", 0), image, 6); // 12 m x 9 m

  it("adds a rectangle room clipped to the floor", () => {
    const { floor, room } = addRectRoom(base, { x: -500, y: 8000, width: 4000, height: 3000 }, "Office");
    expect(floor.rooms).toHaveLength(1);
    expect(room.id).toBe("office");
    expect(polygonBounds(room.polygon)).toEqual({ x: 0, y: 8000, width: 3500, height: 1000 });
  });

  it("rejects rooms that are mis-drags", () => {
    expect(() => addRectRoom(base, { x: 0, y: 0, width: 300, height: 3000 }, "Tiny")).toThrow(/too small/);
    expect(() => addRectRoom(base, { x: 20_000, y: 0, width: 3000, height: 3000 }, "Away")).toThrow(
      /on top of the plan/,
    );
  });

  it("gives rooms with the same name different ids", () => {
    let floor = addRectRoom(base, { x: 0, y: 0, width: 3000, height: 3000 }, "Bedroom").floor;
    const second = addRectRoom(floor, { x: 3000, y: 0, width: 3000, height: 3000 }, "Bedroom");
    expect(second.room.id).toBe("bedroom-2");
    floor = renameRoom(second.floor, "bedroom-2", "  Guest room ");
    expect(floor.rooms[1]!.name).toBe("Guest room");
    expect(floor.rooms[1]!.id).toBe("bedroom-2");
  });

  it("keeps a room's Home Assistant area when it is renamed", () => {
    const areas = [
      { id: "bedroom", name: "Bedroom" },
      { id: "office", name: "Office" },
    ];
    const added = addRectRoom(base, { x: 0, y: 0, width: 3000, height: 3000 }, "Bedroom");
    const renamed = renameRoom(added.floor, added.room.id, "Main bedroom", areas);
    expect(renamed.rooms[0]).toMatchObject({ name: "Main bedroom", haAreaId: "bedroom" });
    // A room already linked keeps its own link, whatever the new name matches.
    const again = renameRoom(renamed, added.room.id, "Office", areas);
    expect(again.rooms[0]).toMatchObject({ name: "Office", haAreaId: "bedroom" });
    // Without areas (the demo, or not paired) it is a plain rename.
    expect(renameRoom(added.floor, added.room.id, "Den").rooms[0]!.haAreaId).toBeUndefined();
  });

  it("names an unnamed room from the suggestions", () => {
    const { room } = addRectRoom(base, { x: 0, y: 0, width: 3000, height: 3000 }, "  ");
    expect(room.name).toBe("Living room");
    const next = addRectRoom(base, { x: 0, y: 0, width: 3000, height: 3000 }, "Living room").floor;
    expect(suggestRoomName(next)).toBe("Kitchen");
  });

  it("removes a room and the radars in it", () => {
    const { floor } = addRectRoom(base, { x: 0, y: 0, width: 3000, height: 3000 }, "Kitchen");
    const withSensor = {
      ...floor,
      sensors: [
        {
          id: "kitchen_radar",
          roomId: "kitchen",
          entityPrefix: "sensor.kitchen_radar",
          pose: { x: 100, y: 100, rotationDeg: 45 },
          flipX: false,
          rangeMm: 6000,
          fovDeg: 120,
        },
      ],
    };
    const removed = removeRoom(withSensor, "kitchen");
    expect(removed.rooms).toHaveLength(0);
    expect(removed.sensors).toHaveLength(0);
  });

  it("makes ids from any name", () => {
    expect(slugify("Salón de estar")).toBe("salon-de-estar");
    expect(slugify("!!!")).toBe("room");
    expect(uniqueId("a", ["a", "a-2"])).toBe("a-3");
  });
});

describe("linkRoomToArea", () => {
  it("links, moves and clears a room's Home Assistant area", () => {
    let floor = { ...createEmptyFloor("main", "Main", 0), widthMm: 10000, heightMm: 8000 };
    floor = addRectRoom(floor, { x: 0, y: 0, width: 3000, height: 3000 }, "Kitchen").floor;
    floor = addRectRoom(floor, { x: 3000, y: 0, width: 3000, height: 3000 }, "Lounge").floor;
    const [kitchen, lounge] = floor.rooms;
    floor = linkRoomToArea(floor, kitchen!.id, "kitchen");
    expect(floor.rooms[0]!.haAreaId).toBe("kitchen");
    floor = linkRoomToArea(floor, lounge!.id, "kitchen");
    expect(floor.rooms[0]!.haAreaId).toBeUndefined();
    expect(floor.rooms[1]!.haAreaId).toBe("kitchen");
    floor = linkRoomToArea(floor, lounge!.id, null);
    expect("haAreaId" in floor.rooms[1]!).toBe(false);
  });
});

