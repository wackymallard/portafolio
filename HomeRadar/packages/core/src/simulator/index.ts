import {
  distance,
  distanceToPolygonEdge,
  insetRect,
  lerpPoint,
  pointInPolygon,
  polygonBounds,
  polygonIsConvex,
  segmentInsidePolygon,
  visualCentre,
  type Point,
} from "../geometry/index";
import { updateMotion, type MotionTrackerState } from "../motion/index";
import type { Snapshot, Track, TrackSource } from "../plan/presence";
import { roomAt, roomCentre } from "../plan/queries";
import { buildRoomGraph, findRoute } from "../plan/routing";
import type { Floor, HomeConfig, Room } from "../plan/types";
import { createRandom, type Random } from "./random";

/**
 * A pretend household for demo mode and for testing the map without hardware.
 *
 * People walk between rooms through the doorways that routing.ts guesses,
 * stop for a while, and sometimes rest for minutes. While resting, the radar
 * loses them (the LD2450 tracks motion, so a still body fades out), which
 * shows the "phone only" case. Now and then an unknown visitor comes in,
 * wanders through a few rooms and leaves again: the "radar only" case.
 *
 * Milestone 1 emits finished tracks. Milestone 4 adds a raw mode that emits
 * noisy LD2450 readings and Bermuda states instead, so demo mode runs through
 * the real fusion pipeline.
 */

export interface SimulatorOptions {
  config: HomeConfig;
  /** Floor to simulate. Defaults to the main floor, else the floor with most rooms. */
  floorId?: string;
  seed?: number;
  /** Epoch ms of the first snapshot. */
  startTime?: number;
  /** Include the occasional unknown visitor. Default true. */
  visitor?: boolean;
  /** Standard deviation of radar position noise. Default 35 mm. */
  radarNoiseMm?: number;
}

export interface Simulator {
  readonly floorId: string | null;
  readonly time: number;
  /** Advances the simulation and returns the new snapshot. */
  step(dtMs: number): Snapshot;
  snapshot(): Snapshot;
}

/** After this long without moving, the radar stops seeing a resting person. */
export const RADAR_DROP_AFTER_MS = 20_000;
const MAX_STEP_MS = 250;
const WALK_SPEED_MM_PER_MS: [number, number] = [0.9, 1.3];
const FIDGET_SPEED_MM_PER_MS = 0.25;
const ROOM_MARGIN_MM = 450;

interface Dwelling {
  kind: "dwelling";
  until: number;
  rest: boolean;
  restStart: number;
  nextFidgetAt: number;
}

interface Walking {
  kind: "walking";
  path: Point[];
  speed: number;
  /** Set for a small shuffle during a stay: go back to this stay afterwards. */
  resume?: Dwelling;
}

type Activity = Walking | Dwelling;

interface Agent {
  trackId: string;
  personId: string | null;
  visitor: boolean;
  present: boolean;
  position: Point;
  roomId: string;
  targetRoomId: string;
  activity: Activity;
  motion: MotionTrackerState | undefined;
  /** Visitor only. */
  roomsLeft: number;
  leaving: boolean;
  entryRoomId: string;
  absentUntil: number;
}

export function pickSimulationFloor(config: HomeConfig): Floor | undefined {
  const withRooms = config.floors.filter((f) => f.rooms.length > 0);
  return (
    withRooms.find((f) => f.level === 0) ??
    [...withRooms].sort((a, b) => b.rooms.length - a.rooms.length)[0]
  );
}

export function createSimulator(options: SimulatorOptions): Simulator {
  const floor = options.floorId
    ? options.config.floors.find((f) => f.id === options.floorId && f.rooms.length > 0)
    : pickSimulationFloor(options.config);
  const random = createRandom(options.seed ?? 1);
  const noise = options.radarNoiseMm ?? 35;
  let time = options.startTime ?? 0;
  let visitCount = 0;

  if (!floor) {
    return {
      floorId: null,
      get time() {
        return time;
      },
      step(dtMs) {
        time += Math.max(0, dtMs);
        return { ts: time, tracks: [] };
      },
      snapshot: () => ({ ts: time, tracks: [] }),
    };
  }

  const graph = buildRoomGraph(floor);
  const agents: Agent[] = options.config.people.map((person) => {
    const room = random.pick(floor.rooms);
    return {
      trackId: `person:${person.id}`,
      personId: person.id,
      visitor: false,
      present: true,
      position: randomPointInRoom(room, random),
      roomId: room.id,
      targetRoomId: room.id,
      activity: dwell(time, random, false, 2_000, 8_000),
      motion: undefined,
      roomsLeft: 0,
      leaving: false,
      entryRoomId: room.id,
      absentUntil: 0,
    };
  });
  if (options.visitor ?? true) {
    agents.push({
      trackId: "unknown:0",
      personId: null,
      visitor: true,
      present: false,
      position: roomCentre(floor.rooms[0]!),
      roomId: floor.rooms[0]!.id,
      targetRoomId: floor.rooms[0]!.id,
      activity: dwell(time, random, false, 0, 0),
      motion: undefined,
      roomsLeft: 0,
      leaving: false,
      entryRoomId: floor.rooms[0]!.id,
      absentUntil: time + random.range(10_000, 20_000),
    });
  }

  const advance = (dtMs: number) => {
    time += dtMs;
    for (const agent of agents) {
      if (agent.visitor && !agent.present) {
        if (time >= agent.absentUntil) arriveVisitor(agent);
        continue;
      }
      tickAgent(agent, dtMs);
    }
  };

  const arriveVisitor = (agent: Agent) => {
    visitCount += 1;
    const entry =
      floor.rooms.find((r) => /entry|entrance|foyer|hall|front|recibidor|pasillo/i.test(r.name)) ??
      random.pick(floor.rooms);
    agent.trackId = `unknown:${visitCount}`;
    agent.present = true;
    agent.position = randomPointInRoom(entry, random);
    agent.roomId = entry.id;
    agent.targetRoomId = entry.id;
    agent.roomsLeft = random.int(1, 3);
    agent.leaving = false;
    agent.entryRoomId = entry.id;
    agent.motion = undefined;
    startWalkTo(agent, pickNextRoom(agent.roomId));
  };

  const tickAgent = (agent: Agent, dtMs: number) => {
    const activity = agent.activity;
    if (activity.kind === "walking") {
      let budget = activity.speed * dtMs;
      while (budget > 0 && activity.path.length > 0) {
        const next = activity.path[0]!;
        const d = distance(agent.position, next);
        if (d <= budget) {
          agent.position = next;
          activity.path.shift();
          budget -= d;
        } else {
          agent.position = lerpPoint(agent.position, next, budget / d);
          budget = 0;
        }
      }
      const here = roomAt(floor, agent.position);
      if (here) agent.roomId = here.id;
      if (activity.path.length === 0) {
        if (activity.resume) agent.activity = activity.resume;
        else arrive(agent);
      }
      return;
    }

    if (time >= activity.until) {
      if (agent.visitor && agent.roomsLeft <= 0) {
        // Head back out the way they came in.
        agent.leaving = true;
        const entry = floor.rooms.find((r) => r.id === agent.entryRoomId) ?? floor.rooms[0]!;
        startWalkTo(agent, entry);
        return;
      }
      startWalkTo(agent, pickNextRoom(agent.roomId));
      return;
    }
    if (!activity.rest && time >= activity.nextFidgetAt) {
      const room = floor.rooms.find((r) => r.id === agent.roomId);
      const nudge = {
        x: agent.position.x + random.range(-250, 250),
        y: agent.position.y + random.range(-250, 250),
      };
      activity.nextFidgetAt = time + random.range(3_000, 7_000);
      if (room && pointInPolygon(nudge, room.polygon)) {
        agent.activity = { kind: "walking", path: [nudge], speed: FIDGET_SPEED_MM_PER_MS, resume: activity };
      }
    }
  };

  const arrive = (agent: Agent) => {
    agent.roomId = agent.targetRoomId;
    if (agent.visitor && agent.leaving) {
      agent.present = false;
      agent.absentUntil = time + random.range(40_000, 90_000);
      return;
    }
    if (agent.visitor) {
      agent.roomsLeft -= 1;
      agent.activity = dwell(time, random, false, 5_000, 15_000);
      return;
    }
    const rest = random.chance(0.25);
    agent.activity = rest
      ? dwell(time, random, true, 90_000, 240_000)
      : dwell(time, random, false, 6_000, 20_000);
  };

  const pickNextRoom = (currentRoomId: string): Room => {
    const others = floor.rooms.filter((r) => r.id !== currentRoomId);
    return others.length > 0 ? random.pick(others) : floor.rooms[0]!;
  };

  const startWalkTo = (agent: Agent, room: Room) => {
    // No chain of touching rooms: walk straight there.
    const doorways = findRoute(graph, agent.roomId, room.id) ?? [];
    agent.targetRoomId = room.id;
    agent.activity = {
      kind: "walking",
      path: keepInsideRooms(floor, agent.position, [...doorways, randomPointInRoom(room, random)]),
      speed: random.range(...WALK_SPEED_MM_PER_MS),
    };
  };

  const snapshot = (): Snapshot => {
    const tracks: Track[] = [];
    for (const agent of agents) {
      if (!agent.present) continue;
      agent.motion = updateMotion(agent.motion, agent.position, time);
      const activity = agent.activity;
      const radarLost =
        activity.kind === "dwelling" && activity.rest && time - activity.restStart >= RADAR_DROP_AFTER_MS;
      if (agent.visitor && radarLost) continue;
      const room = floor.rooms.find((r) => r.id === agent.roomId);
      const source: TrackSource = agent.visitor ? "radar" : radarLost ? "phone" : "phone+radar";
      const position =
        source === "phone" && room
          ? roomCentre(room)
          : {
              x: agent.position.x + random.gaussian(noise),
              y: agent.position.y + random.gaussian(noise),
            };
      tracks.push({
        id: agent.trackId,
        personId: agent.personId,
        floorId: floor.id,
        roomId: room?.id ?? null,
        position,
        source,
        motion: agent.motion.info,
      });
    }
    return { ts: time, tracks };
  };

  return {
    floorId: floor.id,
    get time() {
      return time;
    },
    step(dtMs: number) {
      let remaining = Math.max(0, dtMs);
      while (remaining > 0) {
        const chunk = Math.min(MAX_STEP_MS, remaining);
        advance(chunk);
        remaining -= chunk;
      }
      return snapshot();
    },
    snapshot,
  };
}

function dwell(
  now: number,
  random: Random,
  rest: boolean,
  minMs: number,
  maxMs: number,
): Dwelling {
  return {
    kind: "dwelling",
    until: now + random.range(minMs, maxMs),
    rest,
    restStart: now,
    nextFidgetAt: now + random.range(2_000, 5_000),
  };
}

/** Rooms' outlines may be this far off a doorway that sits between two walls. */
const DOORWAY_SLACK_MM = 400;

function nearRoom(p: Point, room: Room): boolean {
  return pointInPolygon(p, room.polygon) || distanceToPolygonEdge(p, room.polygon) <= DOORWAY_SLACK_MM;
}

/**
 * Walking straight across an L-shaped room can cut through its inner corner.
 * Where a leg of the path would leave the room it crosses, detour through the
 * room's middle. Rectangles (and any convex room) are left alone.
 */
export function keepInsideRooms(floor: Floor, from: Point, path: readonly Point[]): Point[] {
  const out: Point[] = [];
  let previous = from;
  for (const next of path) {
    const fits = floor.rooms.some((r) => segmentInsidePolygon(previous, next, r.polygon, DOORWAY_SLACK_MM));
    if (!fits) {
      const room = floor.rooms.find((r) => !polygonIsConvex(r.polygon) && nearRoom(previous, r) && nearRoom(next, r));
      if (room) out.push(visualCentre(room.polygon));
    }
    out.push(next);
    previous = next;
  }
  return out;
}

/** A random spot inside a room, kept away from the walls. */
export function randomPointInRoom(room: Room, random: Random): Point {
  const bounds = insetRect(polygonBounds(room.polygon), ROOM_MARGIN_MM);
  for (let i = 0; i < 20; i++) {
    const p = {
      x: random.range(bounds.x, bounds.x + bounds.width),
      y: random.range(bounds.y, bounds.y + bounds.height),
    };
    if (pointInPolygon(p, room.polygon)) return p;
  }
  return roomCentre(room);
}

export { createRandom, type Random } from "./random";
