import { findRoomForArea } from "../home/presence";
import type { BridgeLive } from "../home/types";
import type { Track } from "../plan/presence";
import type { Floor } from "../plan/types";

/**
 * Activity history: room visits, one per person per stay in a room.
 *
 * Only household members (people with a phone) get visits, and only rooms
 * and times are kept, never positions. The bridge records them as the live
 * data comes in and keeps them for a few weeks; the app asks for a day at a
 * time.
 */

/** Where someone was: a room on the plan, or a Home Assistant area that isn't on it. */
export interface Place {
  floorId: string | null;
  roomId: string | null;
  areaId: string | null;
  /** The room's (or area's) name at the time, for rooms renamed or deleted since. */
  name: string;
}

export interface Visit extends Place {
  personId: string;
  /** Epoch ms. */
  start: number;
  /** Epoch ms; null while it's still going on. */
  end: number | null;
}

/** A visit still going on, as saved between restarts of the bridge. */
export interface OpenVisit {
  personId: string;
  place: Place;
  start: number;
  /** When they were last seen there. */
  lastAt: number;
}

export interface VisitRecorderOptions {
  /** Stays shorter than this are passing through, and aren't recorded. */
  minStayMs: number;
  /**
   * How long someone can go unseen, or step out for less than `minStayMs`,
   * and still be on the same visit (Bermuda losing the phone for a moment,
   * or flickering to the next room).
   */
  rejoinMs: number;
}

export const DEFAULT_VISITS: VisitRecorderOptions = { minStayMs: 30_000, rejoinMs: 120_000 };

/** The same room (or, off the plan, the same area). */
export function placeKey(place: Place): string {
  if (place.floorId && place.roomId) return `room:${place.floorId}/${place.roomId}`;
  if (place.areaId) return `area:${place.areaId}`;
  return `name:${place.name}`;
}

export const samePlace = (a: Place, b: Place) => placeKey(a) === placeKey(b);

/**
 * Where each person is, from the bridge's live data: the room of their dot
 * on the plan, or else the room or area their phone is in. Null when the
 * phone isn't in any area (away, or not seen).
 */
export function placesFromLive(
  floors: readonly Floor[],
  people: readonly { id: string }[],
  live: BridgeLive,
): Map<string, Place | null> {
  const places = placesFromTracks(floors, people, live.tracks ?? []);
  const presenceById = new Map(live.people.map((p) => [p.personId, p]));
  for (const person of people) {
    if (places.get(person.id)) continue;
    const presence = presenceById.get(person.id);
    if (!presence || (!presence.areaId && !presence.areaName)) continue;
    const match = findRoomForArea([...floors], presence.areaId, presence.areaName);
    places.set(
      person.id,
      match
        ? { floorId: match.floor.id, roomId: match.room.id, areaId: match.room.haAreaId ?? presence.areaId, name: match.room.name }
        : { floorId: null, roomId: null, areaId: presence.areaId, name: presence.areaName ?? presence.areaId! },
    );
  }
  return places;
}

/** Where each person's dot is, by room. People without a dot in a room are null. */
export function placesFromTracks(
  floors: readonly Floor[],
  people: readonly { id: string }[],
  tracks: readonly Track[],
): Map<string, Place | null> {
  const places = new Map<string, Place | null>();
  for (const person of people) {
    const track = tracks.find((t) => t.personId === person.id);
    const floor = track ? floors.find((f) => f.id === track.floorId) : undefined;
    const room = track && floor ? floor.rooms.find((r) => r.id === track.roomId) : undefined;
    places.set(person.id, room && floor ? { floorId: floor.id, roomId: room.id, areaId: room.haAreaId ?? null, name: room.name } : null);
  }
  return places;
}

interface PersonState {
  current: OpenVisit | null;
  /** A different room they've been in since `since`, not long enough to count yet. */
  pending: { place: Place; since: number } | null;
}

/**
 * Turns "where is everyone now", observed every few seconds, into visits.
 *
 * - A visit starts once someone has been in a room for `minStayMs`, and is
 *   dated from when they walked in. Shorter stays are passing through.
 * - It ends when they have been somewhere else for `minStayMs` (dated from
 *   when they were last seen in the room), or when they haven't been seen
 *   anywhere for `rejoinMs`.
 * - Stepping out for less than `minStayMs`, or going unseen for less than
 *   `rejoinMs`, doesn't end it.
 */
export class VisitRecorder {
  private people = new Map<string, PersonState>();
  private readonly options: VisitRecorderOptions;

  constructor(options: Partial<VisitRecorderOptions> = {}) {
    this.options = { ...DEFAULT_VISITS, ...options };
  }

  /** Where everyone is at `ts`. People missing from `places` count as not seen. Returns the visits that ended. */
  observe(ts: number, places: ReadonlyMap<string, Place | null>): Visit[] {
    const o = this.options;
    const ended: Visit[] = [];
    for (const personId of new Set([...this.people.keys(), ...places.keys()])) {
      const place = places.get(personId) ?? null;
      let state = this.people.get(personId);
      if (!state) {
        if (!place) continue;
        state = { current: null, pending: null };
        this.people.set(personId, state);
      }
      const current = state.current;
      if (place && current && samePlace(place, current.place)) {
        current.lastAt = ts;
        current.place = place;
        state.pending = null;
        continue;
      }
      if (!place) {
        state.pending = null;
      } else if (state.pending && samePlace(state.pending.place, place)) {
        state.pending.place = place;
        if (ts - state.pending.since >= o.minStayMs) {
          if (current) ended.push(closed(current));
          state.current = { personId, place, start: state.pending.since, lastAt: ts };
          state.pending = null;
          continue;
        }
      } else {
        state.pending = { place, since: ts };
      }
      if (current && ts - current.lastAt > o.rejoinMs) {
        ended.push(closed(current));
        state.current = null;
      }
      if (!state.current && !state.pending) this.people.delete(personId);
    }
    return ended;
  }

  /** Visits going on now (end is null). */
  ongoing(): Visit[] {
    return [...this.people.values()]
      .filter((s) => s.current)
      .map((s) => ({ ...s.current!.place, personId: s.current!.personId, start: s.current!.start, end: null }));
  }

  /** What to save so a restart carries on the same visits. */
  checkpoint(): OpenVisit[] {
    return [...this.people.values()].filter((s) => s.current).map((s) => ({ ...s.current!, place: { ...s.current!.place } }));
  }

  /**
   * Picks up visits saved by `checkpoint()`. Those whose person hasn't been
   * seen for longer than `rejoinMs` by `now` are returned as ended.
   */
  restore(open: readonly OpenVisit[], now: number): Visit[] {
    const ended: Visit[] = [];
    for (const visit of open) {
      if (now - visit.lastAt > this.options.rejoinMs) {
        ended.push(closed(visit));
        continue;
      }
      this.people.set(visit.personId, { current: { ...visit, place: { ...visit.place } }, pending: null });
    }
    return ended;
  }

  /** Stops following someone (removed from the household); their current visit is dropped. */
  forget(personId: string): void {
    this.people.delete(personId);
  }

  /** Forgets everything in progress (history cleared). */
  clear(): void {
    this.people.clear();
  }
}

function closed(open: OpenVisit): Visit {
  return { ...open.place, personId: open.personId, start: open.start, end: open.lastAt };
}

/** A visit cut to one day (or any range): `from`/`until` are the part inside it. */
export interface RangeVisit extends Visit {
  from: number;
  until: number;
  /** Still going on: `until` is now. */
  ongoing: boolean;
}

/**
 * The visits that overlap [from, to), oldest first, each cut to the range.
 * Ongoing visits run until `now`.
 */
export function visitsInRange(visits: readonly Visit[], from: number, to: number, now: number): RangeVisit[] {
  const out: RangeVisit[] = [];
  for (const visit of visits) {
    const end = visit.end ?? now;
    if (end <= from || visit.start >= to || end <= visit.start) continue;
    out.push({ ...visit, from: Math.max(visit.start, from), until: Math.min(end, to), ongoing: visit.end === null && now < to });
  }
  return out.sort((a, b) => a.from - b.from || a.personId.localeCompare(b.personId));
}

export interface PlaceTime {
  key: string;
  place: Place;
  ms: number;
  /** The same time split by person, most first. */
  people: { personId: string; ms: number }[];
}

/** Time spent in each room, most first. */
export function timeByPlace(visits: readonly RangeVisit[]): PlaceTime[] {
  const totals = new Map<string, { entry: PlaceTime; byPerson: Map<string, number> }>();
  for (const visit of visits) {
    const key = placeKey(visit);
    let total = totals.get(key);
    if (!total) {
      const place = { floorId: visit.floorId, roomId: visit.roomId, areaId: visit.areaId, name: visit.name };
      total = { entry: { key, place, ms: 0, people: [] }, byPerson: new Map() };
      totals.set(key, total);
    }
    const ms = visit.until - visit.from;
    total.entry.ms += ms;
    total.byPerson.set(visit.personId, (total.byPerson.get(visit.personId) ?? 0) + ms);
  }
  return [...totals.values()]
    .map(({ entry, byPerson }) => ({
      ...entry,
      people: [...byPerson].map(([personId, ms]) => ({ personId, ms })).sort((a, b) => b.ms - a.ms || a.personId.localeCompare(b.personId)),
    }))
    .sort((a, b) => b.ms - a.ms || a.place.name.localeCompare(b.place.name));
}

/** A row of the activity timeline: a visit, or a stretch when someone wasn't seen in any room. */
export type TimelineEntry =
  | { kind: "visit"; visit: RangeVisit }
  | { kind: "gap"; personId: string; from: number; until: number; ongoing: boolean };

/**
 * The visits newest first, with a gap row wherever someone went unseen (out,
 * or their phone in no area) for at least `gapMs`. When `now` falls inside
 * the range, a gap runs from their last visit until now.
 */
export function activityTimeline(
  visits: readonly RangeVisit[],
  options: { gapMs: number; now: number; from: number; to: number },
): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  const byPerson = new Map<string, RangeVisit[]>();
  for (const visit of visits) {
    entries.push({ kind: "visit", visit });
    const list = byPerson.get(visit.personId) ?? [];
    list.push(visit);
    byPerson.set(visit.personId, list);
  }
  const nowInRange = options.now >= options.from && options.now < options.to;
  for (const [personId, list] of byPerson) {
    list.sort((a, b) => a.from - b.from);
    let lastUntil = list[0]!.until;
    for (const visit of list.slice(1)) {
      if (visit.from - lastUntil >= options.gapMs) entries.push({ kind: "gap", personId, from: lastUntil, until: visit.from, ongoing: false });
      lastUntil = Math.max(lastUntil, visit.until);
    }
    const last = list[list.length - 1]!;
    if (nowInRange && !last.ongoing && options.now - lastUntil >= options.gapMs) {
      entries.push({ kind: "gap", personId, from: lastUntil, until: options.now, ongoing: true });
    }
  }
  const startOf = (e: TimelineEntry) => (e.kind === "visit" ? e.visit.from : e.from);
  const personOf = (e: TimelineEntry) => (e.kind === "visit" ? e.visit.personId : e.personId);
  return entries.sort((a, b) => startOf(b) - startOf(a) || personOf(a).localeCompare(personOf(b)));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string | null => v === null || (typeof v === "string" && v.length <= HISTORY_LIMITS.idLength);

/** A well-formed visit (from the network or a file). */
export function isVisit(v: unknown): v is Visit {
  if (!isObject(v)) return false;
  return (
    typeof v.personId === "string" &&
    v.personId.length > 0 &&
    v.personId.length <= HISTORY_LIMITS.idLength &&
    isId(v.floorId) &&
    isId(v.roomId) &&
    isId(v.areaId) &&
    typeof v.name === "string" &&
    v.name.length <= HISTORY_LIMITS.nameLength &&
    isTime(v.start) &&
    (v.end === null || (isTime(v.end) && v.end >= v.start))
  );
}

/** Limits on what a phone may ask for and what a bridge sends. */
export const HISTORY_LIMITS = {
  /** Longest range in one request. */
  rangeMs: 8 * 24 * 60 * 60 * 1000,
  /** Most visits in one answer (the most recent are kept). */
  visits: 3000,
  nameLength: 120,
  idLength: 120,
};

export { startOfLocalDay, addLocalDays } from "./days";
export { demoHistory, type DemoHistoryOptions } from "./demo";
