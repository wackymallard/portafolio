import type { Floor, HomeConfig, Room } from "../plan/types";
import { createRandom, type Random } from "../simulator/random";
import { addLocalDays, startOfLocalDay } from "./days";
import type { Place, Visit } from "./index";

/**
 * Made-up past days for the demo, so the Activity tab has something to show
 * before the demo has run for long. A fictional routine: bed at night,
 * bathroom and kitchen in the morning, work (or out) during the week, kitchen,
 * dining and living room in the evening. Each day comes out the same every
 * time for the same seed, so the history doesn't change between visits.
 */
export interface DemoHistoryOptions {
  /** Visits end at this time; later parts of today are left out. */
  now: number;
  /** How many days before today to fill in, besides today. */
  days: number;
  seed?: number;
}

type Kind = "bed" | "bath" | "kitchen" | "dining" | "living" | "work" | "hall";

const KINDS: [Kind, RegExp][] = [
  ["hall", /hall|landing|entry|stair|foyer|corridor/i],
  ["bath", /bath|toilet|\bwc\b|powder|shower/i],
  ["kitchen", /kitchen/i],
  ["dining", /dining/i],
  ["living", /living|lounge|family|den\b|tv|sitting/i],
  ["work", /office|study|desk|work/i],
  ["bed", /bed|sleep/i],
];

const MINUTE = 60_000;

export function demoHistory(config: HomeConfig, options: DemoHistoryOptions): Visit[] {
  const rooms = sortRooms(config.floors);
  if (rooms.all.length === 0) return [];
  const seed = options.seed ?? 7;
  const today = startOfLocalDay(options.now);
  const visits: Visit[] = [];
  config.people.forEach((person, index) => {
    // Everyone shares the main bedroom; someone with a home office uses it.
    const at = (kind: Kind, rng: Random): Place => toPlace(pickRoom(rooms, kind, index, rng));
    for (let day = addLocalDays(today, -options.days - 1); day <= today; day = addLocalDays(day, 1)) {
      const dayNumber = Math.round(day / (24 * 60 * MINUTE));
      const rng = createRandom(hash(seed, index, dayNumber));
      const weekday = new Date(day).getDay();
      const weekend = weekday === 0 || weekday === 6;
      const out = !weekend && index % 2 === 0;
      const wake = wakeTime(seed, index, day);
      const bedtime = day + (22.5 * 60 + rng.int(0, 90)) * MINUTE;
      const nextWake = wakeTime(seed, index, addLocalDays(day, 1));

      const plan: { kind: Kind; minutes: number }[] = [];
      plan.push({ kind: "bath", minutes: rng.int(8, 20) });
      plan.push({ kind: "kitchen", minutes: rng.int(15, 35) });
      if (out) {
        plan.push({ kind: "hall", minutes: -1 }); // leave until the evening
      } else {
        const until = 17 * 60;
        let clock = wakeMinutes(seed, index, day) + 60;
        while (clock < until) {
          const kind: Kind = weekend ? rng.pick<Kind>(["living", "living", "kitchen", "work", "dining"]) : rng.pick<Kind>(["work", "work", "work", "kitchen", "living"]);
          const minutes = kind === "work" ? rng.int(45, 140) : rng.int(10, 45);
          plan.push({ kind, minutes });
          clock += minutes + 2;
          if (rng.chance(0.35)) {
            plan.push({ kind: "bath", minutes: rng.int(3, 8) });
            clock += 6;
          }
        }
      }
      plan.push({ kind: "kitchen", minutes: rng.int(30, 60) });
      plan.push({ kind: "dining", minutes: rng.int(20, 45) });
      for (let i = 0; i < 3; i++) {
        plan.push({ kind: "living", minutes: rng.int(30, 80) });
        if (rng.chance(0.4)) plan.push({ kind: "bath", minutes: rng.int(3, 8) });
      }

      let t = wake;
      for (const step of plan) {
        if (step.minutes < 0) {
          // Out for the day: back between 5 and 6:30 PM.
          t = Math.max(t, day + (17 * 60 + rng.int(0, 90)) * MINUTE);
          continue;
        }
        if (t >= bedtime) break;
        const start = t;
        const end = Math.min(start + step.minutes * MINUTE, bedtime);
        add(visits, person.id, at(step.kind, rng), start, end);
        // Walking between rooms; now and then long enough to count as a visit.
        t = end + rng.int(20, 90) * 1000;
        if (rng.chance(0.15)) {
          const hallEnd = t + rng.int(1, 3) * MINUTE;
          add(visits, person.id, at("hall", rng), t, hallEnd);
          t = hallEnd + rng.int(10, 40) * 1000;
        }
      }
      add(visits, person.id, at("bed", rng), Math.max(t, bedtime), nextWake);
    }
  });
  return visits
    .filter((v) => v.start < options.now && v.end! > addLocalDays(today, -options.days))
    .map((v) => (v.end! > options.now ? { ...v, end: options.now } : v))
    .sort((a, b) => a.start - b.start);
}

function add(visits: Visit[], personId: string, place: Place, start: number, end: number) {
  if (end - start < MINUTE) return;
  visits.push({ ...place, personId, start, end });
}

function wakeMinutes(seed: number, index: number, day: number): number {
  const weekday = new Date(day).getDay();
  const weekend = weekday === 0 || weekday === 6;
  const rng = createRandom(hash(seed, index, Math.round(day / (24 * 60 * MINUTE)), 1));
  return 6 * 60 + 30 + rng.int(0, 75) + (weekend ? 75 : 0);
}

function wakeTime(seed: number, index: number, day: number): number {
  return day + wakeMinutes(seed, index, day) * MINUTE;
}

function hash(...parts: number[]): number {
  let h = 2166136261;
  for (const part of parts) {
    h ^= part | 0;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

interface RoomRef {
  floor: Floor;
  room: Room;
}

interface SortedRooms {
  all: RoomRef[];
  byKind: Map<Kind, RoomRef[]>;
}

function sortRooms(floors: readonly Floor[]): SortedRooms {
  const all = [...floors].sort((a, b) => a.level - b.level).flatMap((floor) => floor.rooms.map((room) => ({ floor, room })));
  const byKind = new Map<Kind, RoomRef[]>();
  for (const ref of all) {
    const kind = KINDS.find(([, pattern]) => pattern.test(ref.room.name))?.[0];
    if (kind) byKind.set(kind, [...(byKind.get(kind) ?? []), ref]);
  }
  // The main bedroom first.
  byKind.get("bed")?.sort((a, b) => Number(/primary|master|main/i.test(b.room.name)) - Number(/primary|master|main/i.test(a.room.name)));
  return { all, byKind };
}

function pickRoom(rooms: SortedRooms, kind: Kind, personIndex: number, rng: Random): RoomRef {
  const choices = rooms.byKind.get(kind);
  if (choices && choices.length > 0) {
    if (kind === "bed") return choices[0]!;
    if (kind === "work") return choices[personIndex % choices.length]!;
    return rng.pick(choices);
  }
  const fallback = rooms.all.filter((r) => !KINDS[0]![1].test(r.room.name));
  return rng.pick(fallback.length > 0 ? fallback : rooms.all);
}

function toPlace({ floor, room }: RoomRef): Place {
  return { floorId: floor.id, roomId: room.id, areaId: room.haAreaId ?? null, name: room.name };
}
