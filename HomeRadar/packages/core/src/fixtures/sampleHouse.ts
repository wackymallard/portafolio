import { rectToPolygon } from "../geometry/index";
import { createPerson } from "../plan/people";
import type { Floor, HomeConfig, RadarSensor, Room } from "../plan/types";

/**
 * A made-up two-storey house for demo mode. Nothing here describes a real
 * home or person: App Review and new users see this, not anyone's own plan.
 */

const room = (id: string, name: string, x: number, y: number, w: number, h: number): Room => ({
  id,
  name,
  polygon: rectToPolygon({ x, y, width: w, height: h }),
});

const radar = (
  id: string,
  roomId: string,
  x: number,
  y: number,
  rotationDeg: number,
): RadarSensor => ({
  id,
  roomId,
  entityPrefix: `sensor.${id}`,
  pose: { x, y, rotationDeg },
  flipX: false,
  rangeMm: 6000,
  fovDeg: 120,
});

const ground: Floor = {
  id: "ground",
  name: "Ground floor",
  level: 0,
  widthMm: 12_000,
  heightMm: 9_000,
  rooms: [
    room("living", "Living room", 0, 0, 5200, 4200),
    room("kitchen", "Kitchen", 5200, 0, 3600, 4200),
    room("dining", "Dining room", 8800, 0, 3200, 4200),
    room("hallway", "Hallway", 0, 4200, 12_000, 1600),
    room("office", "Office", 0, 5800, 3800, 3200),
    room("bathroom", "Bathroom", 3800, 5800, 2200, 3200),
    room("guest", "Guest room", 6000, 5800, 3400, 3200),
    room("entry", "Entry", 9400, 5800, 2600, 3200),
  ],
  // No radar in the bathroom, on purpose.
  sensors: [
    radar("living_radar", "living", 2600, 120, 90),
    radar("kitchen_radar", "kitchen", 7000, 120, 90),
    radar("dining_radar", "dining", 10_400, 120, 90),
    radar("hallway_radar", "hallway", 120, 5000, 0),
    radar("office_radar", "office", 1900, 8880, 270),
    radar("guest_radar", "guest", 7700, 8880, 270),
    radar("entry_radar", "entry", 11_880, 7400, 180),
  ],
};

const upstairs: Floor = {
  id: "upstairs",
  name: "Upstairs",
  level: 1,
  widthMm: 12_000,
  heightMm: 9_000,
  rooms: [
    room("bedroom-1", "Bedroom", 0, 0, 5000, 4400),
    room("bedroom-2", "Kids' room", 5000, 0, 4000, 4400),
    room("bath-up", "Bathroom", 9000, 0, 3000, 4400),
    room("landing", "Landing", 0, 4400, 12_000, 1600),
    room("primary", "Primary bedroom", 0, 6000, 7000, 3000),
    room("study", "Study", 7000, 6000, 5000, 3000),
  ],
  sensors: [
    radar("bedroom_radar", "bedroom-1", 2500, 120, 90),
    radar("kids_radar", "bedroom-2", 7000, 120, 90),
    radar("landing_radar", "landing", 11_880, 5200, 180),
    radar("primary_radar", "primary", 3500, 8880, 270),
    radar("study_radar", "study", 9500, 8880, 270),
  ],
};

export const sampleHouse: HomeConfig = {
  version: 1,
  name: "Sample house",
  floors: [upstairs, ground],
  people: [createPerson("Alex", 0), createPerson("Robin", 1)],
};
