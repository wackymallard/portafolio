import type { Point } from "../geometry/index";

/** A floor plan image placed under the map. */
export interface FloorImage {
  /** file://, https:// or data: URI. On the phone this points into app storage. */
  uri: string;
  widthPx: number;
  heightPx: number;
  /** Millimetres per image pixel, set by calibrating against a known wall. */
  mmPerPx: number;
  /** False until the user has set the scale; mmPerPx is a guess until then. */
  calibrated: boolean;
}

export interface Room {
  id: string;
  name: string;
  /** Home Assistant area id (linked in the editor, milestone 3). */
  haAreaId?: string;
  /** Outline in floor millimetres. A rectangle is four points. */
  polygon: Point[];
}

export interface SensorPose {
  /** Sensor position on the floor, millimetres. */
  x: number;
  y: number;
  /**
   * The direction the sensor faces, degrees. 0 points towards +x (right on
   * the plan) and angles grow clockwise on screen, because y points down.
   */
  rotationDeg: number;
}

export interface RadarSensor {
  id: string;
  roomId: string;
  /** Entity id prefix, e.g. "sensor.kitchen_radar" for sensor.kitchen_radar_target_1_x. */
  entityPrefix: string;
  pose: SensorPose;
  /** Mirror the radar's x axis (for sensors mounted upside down). */
  flipX: boolean;
  /** Useful detection range, millimetres. The LD2450 reaches about 6 m. */
  rangeMm: number;
  /** Horizontal field of view, degrees. The LD2450 covers about 120°. */
  fovDeg: number;
}

export interface Floor {
  id: string;
  name: string;
  /** Storey number: -1 basement, 0 main, 1 upper. Used for ordering. */
  level: number;
  widthMm: number;
  heightMm: number;
  image?: FloorImage;
  rooms: Room[];
  sensors: RadarSensor[];
}

export interface Person {
  id: string;
  name: string;
  /** One or two characters drawn inside the dot. */
  initial: string;
  color: string;
  /** Bermuda area sensor for this person's phone, e.g. "sensor.juan_phone_area". */
  phoneAreaEntity?: string;
}

export interface HomeConfig {
  version: 1;
  name: string;
  floors: Floor[];
  people: Person[];
}
