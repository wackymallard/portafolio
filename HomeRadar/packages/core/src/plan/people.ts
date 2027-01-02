import { personColor } from "../theme/index";
import { createEmptyFloor, slugify } from "./editor";
import type { Floor, HomeConfig, Person } from "./types";

/** "Juan" -> J, "Mary Ann" -> MA. */
export function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.charAt(0).toUpperCase();
  return (words[0]!.charAt(0) + words[1]!.charAt(0)).toUpperCase();
}

/**
 * A person with a colour from the palette by position. The phone entity
 * defaults to Bermuda's naming, e.g. "Juan" -> sensor.juan_phone_area.
 */
export function createPerson(name: string, index: number, phoneAreaEntity?: string): Person {
  const id = slugify(name);
  return {
    id,
    name,
    initial: initialsFor(name),
    color: personColor(index),
    phoneAreaEntity: phoneAreaEntity ?? `sensor.${id.replace(/-/g, "_")}_phone_area`,
  };
}

export const DEFAULT_FLOOR_NAMES: ReadonlyArray<{ id: string; name: string; level: number }> = [
  { id: "upper", name: "Upper", level: 1 },
  { id: "main", name: "Main", level: 0 },
  { id: "basement", name: "Basement", level: -1 },
];

/** A home with empty floors, ready for plans to be uploaded. */
export function createHomeConfig(
  name: string,
  people: Person[],
  floors: Floor[] = DEFAULT_FLOOR_NAMES.map((f) => createEmptyFloor(f.id, f.name, f.level)),
): HomeConfig {
  return { version: 1, name, floors, people };
}
