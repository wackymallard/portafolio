import type { PhoneRoom } from "../fusion/index";
import type { Snapshot, Track } from "../plan/presence";
import { roomCentre } from "../plan/queries";
import type { Floor, Room } from "../plan/types";
import type { BridgeLive, BridgePerson, HaArea, PersonPresence } from "./types";

/** States that mean "not in any area right now". */
const MISSING_STATES = new Set(["", "unknown", "unavailable", "none", "not_home", "not home", "away", "home"]);

export function isMissingState(state: string | null | undefined): boolean {
  return state === null || state === undefined || MISSING_STATES.has(state.trim().toLowerCase());
}

/** For loose name matching: "Living Room", "living_room" and "living-room" all become "livingroom". */
export function normaliseName(name: string): string {
  const decomposed = typeof name.normalize === "function" ? name.normalize("NFD") : name;
  return decomposed.toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
}

/**
 * Works out which Home Assistant area a Bermuda sensor is reporting. Bermuda
 * normally reports the area's name, but an area id or an attribute also
 * works. A state that matches no area is kept as a name, so a room with the
 * same name can still match it.
 */
export function resolveArea(
  state: string | null,
  attributes: Record<string, unknown> | undefined,
  areas: HaArea[],
): { areaId: string | null; areaName: string | null } {
  if (isMissingState(state)) return { areaId: null, areaName: null };
  const byId = new Map(areas.map((a) => [a.id, a]));
  for (const key of ["area_id", "area"]) {
    const value = attributes?.[key];
    if (typeof value === "string" && byId.has(value)) {
      const area = byId.get(value)!;
      return { areaId: area.id, areaName: area.name };
    }
  }
  const raw = state!.trim();
  const exact = byId.get(raw);
  if (exact) return { areaId: exact.id, areaName: exact.name };
  const key = normaliseName(raw);
  const named = areas.find((a) => normaliseName(a.name) === key) ?? areas.find((a) => normaliseName(a.id) === key);
  if (named) return { areaId: named.id, areaName: named.name };
  return { areaId: null, areaName: raw };
}

export interface RoomMatch {
  floor: Floor;
  room: Room;
  /** "link": the room is linked to this area. "name": the names match. */
  via: "link" | "name";
}

/**
 * The room on your plan for a Home Assistant area: a room linked to the area
 * first, otherwise a room with the same name (rooms linked to some other
 * area are left out).
 */
export function findRoomForArea(floors: Floor[], areaId: string | null, areaName: string | null): RoomMatch | null {
  if (areaId) {
    for (const floor of floors) {
      const room = floor.rooms.find((r) => r.haAreaId === areaId);
      if (room) return { floor, room, via: "link" };
    }
  }
  const keys = [areaName, areaId].filter((k): k is string => Boolean(k)).map(normaliseName).filter(Boolean);
  if (keys.length === 0) return null;
  for (const floor of floors) {
    const room = floor.rooms.find((r) => !r.haAreaId && keys.includes(normaliseName(r.name)));
    if (room) return { floor, room, via: "name" };
  }
  return null;
}

/** The area a room would match by name, for showing "matched automatically" in the editor. */
export function areaMatchingRoomName(room: Room, areas: HaArea[]): HaArea | undefined {
  const key = normaliseName(room.name);
  if (!key) return undefined;
  return areas.find((a) => normaliseName(a.name) === key) ?? areas.find((a) => normaliseName(a.id) === key);
}

export interface PersonPlacement {
  presence: PersonPresence | undefined;
  match: RoomMatch | null;
}

/**
 * Turns the bridge's live data into map tracks. Milestone 2 has phones only:
 * each person is drawn at the centre of their room ("phone only"). Radar
 * targets join the map once radars are placed on the plan (milestone 3).
 */
export function buildLiveSnapshot(
  floors: Floor[],
  people: BridgePerson[],
  live: BridgeLive,
): { snapshot: Snapshot; placements: Map<string, PersonPlacement> } {
  const presenceById = new Map(live.people.map((p) => [p.personId, p]));
  const placements = new Map<string, PersonPlacement>();
  const tracks: Track[] = [];
  for (const person of people) {
    const presence = presenceById.get(person.id);
    const match = presence ? findRoomForArea(floors, presence.areaId, presence.areaName) : null;
    placements.set(person.id, { presence, match });
    if (!match) continue;
    tracks.push({
      id: `person:${person.id}`,
      personId: person.id,
      floorId: match.floor.id,
      roomId: match.room.id,
      position: roomCentre(match.room),
      source: "phone",
      motion: { state: "still", since: presence?.since ?? live.ts },
    });
  }
  return { snapshot: { ts: live.ts, tracks }, placements };
}

/** Which room on the plan each person's phone is in, for the fusion engine. */
export function phoneRoomsFromLive(floors: Floor[], people: readonly { id: string }[], live: BridgeLive): PhoneRoom[] {
  const presenceById = new Map(live.people.map((p) => [p.personId, p]));
  return people.map((person) => {
    const presence = presenceById.get(person.id);
    const match = presence ? findRoomForArea(floors, presence.areaId, presence.areaName) : null;
    return {
      personId: person.id,
      floorId: match?.floor.id ?? null,
      roomId: match?.room.id ?? null,
      since: presence?.since ?? null,
    };
  });
}

/**
 * One short line for someone who isn't on the map, so you can tell "away"
 * from "in an area you haven't drawn" from "sensor missing".
 */
export function describeUnplaced(placement: PersonPlacement | undefined): string {
  const presence = placement?.presence;
  if (!presence) return "Waiting for the bridge";
  if (presence.state === null) return "Phone sensor not found";
  const state = presence.state.trim().toLowerCase();
  if (state === "not_home" || state === "not home" || state === "away") return "Away";
  if (state === "home") return "Home · room unknown";
  if (isMissingState(presence.state)) return "Phone not seen";
  return `${presence.areaName ?? presence.state} · not on your plan`;
}
