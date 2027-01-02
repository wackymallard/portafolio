import { describe, expect, it } from "vitest";
import {
  areaMatchingRoomName,
  buildLiveSnapshot,
  describeUnplaced,
  discoverEntities,
  findRoomForArea,
  isMissingState,
  normaliseName,
  parseXy,
  radarHealthEntityIds,
  readRadarFrame,
  resolveArea,
  suggestPersonName,
  watchedEntityIds,
  type BridgeLive,
  type BridgePerson,
  type HaArea,
  type HaState,
} from "../home/index";
import { addRectRoom, createEmptyFloor } from "../plan/editor";
import { formatStatus } from "../motion/index";
import type { Floor } from "../plan/types";

const state = (entity_id: string, value: string, attributes: Record<string, unknown> = {}): HaState => ({
  entity_id,
  state: value,
  attributes,
  last_changed: "2026-12-17T10:00:00+00:00",
  last_updated: "2026-12-17T10:00:00+00:00",
});

const radarStates = (prefix: string, targets: Array<[number, number]>) =>
  targets.flatMap(([x, y], i) => [state(`${prefix}_target_${i + 1}_x`, String(x)), state(`${prefix}_target_${i + 1}_y`, String(y))]);

const xyStates = (prefix: string, values: string[]) => values.map((value, i) => state(`${prefix}_target_${i + 1}_xy`, value));
const byId = (states: HaState[]) => new Map(states.map((s) => [s.entity_id, s]));

describe("discoverEntities", () => {
  const states: HaState[] = [
    state("sensor.juan_phone_area", "Kitchen", { friendly_name: "Juan Phone Area" }),
    state("sensor.solar_panel_area", "42", { friendly_name: "Solar panel area" }),
    ...radarStates("sensor.kitchen_radar", [
      [0, 0],
      [0, 0],
      [0, 0],
    ]),
    state("sensor.kitchen_radar_target_1_speed", "0"),
    state("sensor.hall_radar_target_1_x", "10"),
    state("light.kitchen", "on"),
  ];

  it("finds Bermuda sensors by platform when the registry knows them", () => {
    const found = discoverEntities(states, {
      entities: [
        { entity_id: "sensor.juan_phone_area", platform: "bermuda" },
        { entity_id: "sensor.solar_panel_area", platform: "template" },
      ],
    });
    expect(found.phones.map((p) => p.entityId)).toEqual(["sensor.juan_phone_area"]);
    expect(found.phones[0]).toMatchObject({ fromBermuda: true, suggestedPersonName: "Juan", state: "Kitchen" });
  });

  it("falls back to the _area naming without a registry", () => {
    const found = discoverEntities(states);
    expect(found.phones.map((p) => p.entityId)).toEqual(["sensor.juan_phone_area", "sensor.solar_panel_area"]);
  });

  it("groups radar sensors by prefix and names them after their device", () => {
    const found = discoverEntities(states, {
      entities: [{ entity_id: "sensor.kitchen_radar_target_1_x", platform: "esphome", device_id: "dev1" }],
      devices: [{ id: "dev1", name: "kitchen-radar", name_by_user: "Kitchen radar", area_id: "kitchen" }],
      areas: [
        { area_id: "living_room", name: "Living room" },
        { area_id: "kitchen", name: "Kitchen" },
      ],
    });
    // hall_radar has only target_1_x, so it isn't a complete radar.
    expect(found.radars).toEqual([{ id: "sensor.kitchen_radar", name: "Kitchen radar", areaId: "kitchen" }]);
    expect(found.areas).toEqual([
      { id: "kitchen", name: "Kitchen" },
      { id: "living_room", name: "Living room" },
    ]);
  });

  it("skips disabled entities", () => {
    const found = discoverEntities(states, {
      entities: [{ entity_id: "sensor.juan_phone_area", platform: "bermuda", disabled_by: "user" }],
    });
    expect(found.phones.map((p) => p.entityId)).not.toContain("sensor.juan_phone_area");
  });

  it("suggests person names", () => {
    expect(suggestPersonName("sensor.juan_phone_area", "Juan Phone Area")).toBe("Juan");
    expect(suggestPersonName("sensor.sam_iphone_area", "Sam's iPhone Area")).toBe("Sam");
    expect(suggestPersonName("sensor.sam_phone_area")).toBe("Sam");
  });

  it("lists every entity to watch, including xy and health sensors", () => {
    const ids = watchedEntityIds(["sensor.juan_phone_area"], ["sensor.kitchen_radar"]);
    expect(ids).toHaveLength(15);
    expect(ids).toContain("sensor.kitchen_radar_target_2_xy");
    expect(ids).toContain("switch.kitchen_radar_radar_bluetooth");
  });

  it("finds a radar from its xy sensors alone and names it after its device", () => {
    const found = discoverEntities(xyStates("sensor.kitchen_radar", ["NA", "NA", "NA"]), {
      entities: [{ entity_id: "sensor.kitchen_radar_target_1_xy", platform: "esphome", device_id: "dev1" }],
      devices: [{ id: "dev1", name: "kitchen-radar", name_by_user: "Kitchen radar", area_id: "kitchen" }],
    });
    expect(found.radars).toEqual([{ id: "sensor.kitchen_radar", name: "Kitchen radar", areaId: "kitchen" }]);
  });

  it("doesn't read an xy sensor as an x sensor of another prefix", () => {
    const found = discoverEntities([state("sensor.kitchen_radar_target_1_xy", "NA")]);
    expect(found.radars.map((r) => r.id)).toEqual(["sensor.kitchen_radar"]);
  });
});

describe("parseXy", () => {
  it("reads x,y in millimetres, rounded", () => {
    expect(parseXy("-782,1713")).toEqual({ x: -782, y: 1713 });
    expect(parseXy(" 120.4 , 2350 ")).toEqual({ x: 120, y: 2350 });
  });

  it("reads NA, 0,0 and unknown as no target", () => {
    for (const value of ["NA", "0,0", "unknown"]) expect(parseXy(value)).toBe("none");
  });

  it("reads anything else as no reading", () => {
    for (const value of ["unavailable", "", undefined, "abc"]) expect(parseXy(value)).toBeNull();
  });
});

describe("radarHealthEntityIds", () => {
  it("names the room box's diagnostic entities after the radar prefix", () => {
    expect(radarHealthEntityIds("sensor.kitchen_radar")).toEqual({
      link: "binary_sensor.kitchen_radar_radar_link",
      firmware: "sensor.kitchen_radar_radar_firmware",
      wifi: "sensor.kitchen_radar_wifi_signal",
      bluetoothHeard: "sensor.kitchen_radar_bluetooth_heard",
      radarBluetooth: "switch.kitchen_radar_radar_bluetooth",
    });
  });
});

describe("readRadarFrame", () => {
  it("keeps real targets and drops 0, 0", () => {
    const states = new Map(
      radarStates("sensor.kitchen_radar", [
        [120.4, 2350],
        [0, 0],
        [-800, 1500],
      ]).map((s) => [s.entity_id, s]),
    );
    const frame = readRadarFrame("sensor.kitchen_radar", (id) => states.get(id));
    expect(frame.available).toBe(true);
    expect(frame.targets).toEqual([
      { index: 1, x: 120, y: 2350 },
      { index: 3, x: -800, y: 1500 },
    ]);
    expect(frame.updatedAt).toBe(Date.parse("2026-12-17T10:00:00Z"));
  });

  it("reports an offline radar", () => {
    const states = new Map(
      [state("sensor.r_target_1_x", "unavailable"), state("sensor.r_target_1_y", "unavailable")].map((s) => [s.entity_id, s]),
    );
    const frame = readRadarFrame("sensor.r", (id) => states.get(id));
    expect(frame).toMatchObject({ available: false, targets: [] });
  });

  it("reads xy sensors, one per target", () => {
    const states = byId(xyStates("sensor.kitchen_radar", ["120,2350", "NA", "-800,1500"]));
    const frame = readRadarFrame("sensor.kitchen_radar", (id) => states.get(id));
    expect(frame.available).toBe(true);
    expect(frame.targets).toEqual([
      { index: 1, x: 120, y: 2350 },
      { index: 3, x: -800, y: 1500 },
    ]);
    expect(frame.updatedAt).toBe(Date.parse("2026-12-17T10:00:00Z"));
  });

  it("treats xy sensors that say unknown (just after boot) as nobody there, not offline", () => {
    const states = byId(xyStates("sensor.kitchen_radar", ["unknown", "unknown", "unknown"]));
    expect(readRadarFrame("sensor.kitchen_radar", (id) => states.get(id))).toMatchObject({ available: true, targets: [] });
  });

  it("reports a radar whose xy sensors are unavailable as offline", () => {
    const states = byId(xyStates("sensor.kitchen_radar", ["unavailable", "unavailable", "unavailable"]));
    expect(readRadarFrame("sensor.kitchen_radar", (id) => states.get(id))).toMatchObject({ available: false, targets: [] });
  });

  it("prefers xy over x and y when a radar has both", () => {
    const states = byId([
      ...xyStates("sensor.kitchen_radar", ["100,200"]),
      state("sensor.kitchen_radar_target_1_x", "999"),
      state("sensor.kitchen_radar_target_1_y", "999"),
    ]);
    expect(readRadarFrame("sensor.kitchen_radar", (id) => states.get(id)).targets).toEqual([{ index: 1, x: 100, y: 200 }]);
  });
});

describe("resolveArea", () => {
  const areas: HaArea[] = [
    { id: "kitchen", name: "Kitchen" },
    { id: "living_room", name: "Living Room" },
    { id: "salon", name: "Salón" },
  ];

  it("treats missing states as no area", () => {
    for (const s of [null, "unknown", "unavailable", "not_home", "Away", ""]) {
      expect(isMissingState(s)).toBe(true);
      expect(resolveArea(s, {}, areas)).toEqual({ areaId: null, areaName: null });
    }
  });

  it("matches an area name, an area id or an attribute", () => {
    expect(resolveArea("Living Room", {}, areas)).toEqual({ areaId: "living_room", areaName: "Living Room" });
    expect(resolveArea("living room", {}, areas)).toEqual({ areaId: "living_room", areaName: "Living Room" });
    expect(resolveArea("living_room", {}, areas)).toEqual({ areaId: "living_room", areaName: "Living Room" });
    expect(resolveArea("salon", {}, areas)).toEqual({ areaId: "salon", areaName: "Salón" });
    expect(resolveArea("Something", { area_id: "kitchen" }, areas)).toEqual({ areaId: "kitchen", areaName: "Kitchen" });
  });

  it("keeps an unknown name so a room can still match it", () => {
    expect(resolveArea("Garage", {}, areas)).toEqual({ areaId: null, areaName: "Garage" });
  });

  it("normalises names", () => {
    expect(normaliseName("Living-Room ")).toBe("livingroom");
    expect(normaliseName("Salón")).toBe("salon");
  });
});

function plan(): Floor[] {
  let main = { ...createEmptyFloor("main", "Main", 0), widthMm: 10000, heightMm: 8000 };
  main = addRectRoom(main, { x: 0, y: 0, width: 4000, height: 4000 }, "Kitchen").floor;
  main = addRectRoom(main, { x: 4000, y: 0, width: 6000, height: 4000 }, "Lounge").floor;
  let upper = { ...createEmptyFloor("upper", "Upper", 1), widthMm: 10000, heightMm: 8000 };
  upper = addRectRoom(upper, { x: 0, y: 0, width: 4000, height: 4000 }, "Bedroom").floor;
  return [main, upper];
}

describe("findRoomForArea", () => {
  it("matches by name, across floors", () => {
    const floors = plan();
    expect(findRoomForArea(floors, "kitchen", "Kitchen")).toMatchObject({ room: { name: "Kitchen" }, via: "name" });
    expect(findRoomForArea(floors, null, "bedroom")).toMatchObject({ floor: { id: "upper" }, via: "name" });
    expect(findRoomForArea(floors, "office", "Office")).toBeNull();
    expect(findRoomForArea(floors, null, null)).toBeNull();
  });

  it("prefers an explicit link, and linked rooms don't match other names", () => {
    const floors = plan();
    const lounge = floors[0]!.rooms.find((r) => r.name === "Lounge")!;
    lounge.haAreaId = "living_room";
    expect(findRoomForArea(floors, "living_room", "Living Room")).toMatchObject({ room: { name: "Lounge" }, via: "link" });
    const kitchen = floors[0]!.rooms.find((r) => r.name === "Kitchen")!;
    kitchen.haAreaId = "dining";
    expect(findRoomForArea(floors, "kitchen", "Kitchen")).toBeNull();
  });

  it("suggests the area a room's name matches", () => {
    const kitchen = plan()[0]!.rooms[0]!;
    expect(areaMatchingRoomName(kitchen, [{ id: "kitchen", name: "Kitchen" }])?.id).toBe("kitchen");
    expect(areaMatchingRoomName(kitchen, [{ id: "x", name: "Office" }])).toBeUndefined();
  });
});

describe("buildLiveSnapshot", () => {
  const people: BridgePerson[] = [
    { id: "juan", name: "Juan", initial: "J", color: "#4C9EFF", phoneAreaEntity: "sensor.juan_phone_area" },
    { id: "sam", name: "Sam", initial: "S", color: "#F2994A", phoneAreaEntity: "sensor.sam_phone_area" },
  ];

  it("puts each person at the centre of their room, phone only", () => {
    const since = 1_000_000;
    const live: BridgeLive = {
      ts: since + 5 * 60_000,
      ha: "connected",
      people: [
        { personId: "juan", state: "Kitchen", areaId: "kitchen", areaName: "Kitchen", since },
        { personId: "sam", state: "Office", areaId: null, areaName: "Office", since },
      ],
      radars: [],
    };
    const { snapshot, placements } = buildLiveSnapshot(plan(), people, live);
    expect(snapshot.tracks).toHaveLength(1);
    const juan = snapshot.tracks[0]!;
    expect(juan).toMatchObject({ id: "person:juan", personId: "juan", floorId: "main", source: "phone" });
    expect(juan.position).toEqual({ x: 2000, y: 2000 });
    expect(formatStatus(juan, live.ts)).toBe("In room for 5 min");
    expect(placements.get("sam")?.match).toBeNull();
    expect(placements.get("sam")?.presence?.areaName).toBe("Office");
  });
});

describe("describeUnplaced", () => {
  const at = (state: string | null, areaName: string | null = null) => ({
    presence: { personId: "juan", state, areaId: null, areaName, since: null },
    match: null,
  });

  it("tells the reasons apart", () => {
    expect(describeUnplaced(undefined)).toBe("Waiting for the bridge");
    expect(describeUnplaced(at(null))).toBe("Phone sensor not found");
    expect(describeUnplaced(at("not_home"))).toBe("Away");
    expect(describeUnplaced(at("home"))).toBe("Home · room unknown");
    expect(describeUnplaced(at("unavailable"))).toBe("Phone not seen");
    expect(describeUnplaced(at("Garage", "Garage"))).toBe("Garage · not on your plan");
  });
});
