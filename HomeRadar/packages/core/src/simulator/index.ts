import type { FusionInput } from "../fusion/index";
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
import type { RadarFrame } from "../home/types";
import type { Floor, HomeConfig, Room } from "../plan/types";
import { floorToRadar, inRadarView } from "../transform/index";
import { createRandom, type Random } from "./random";

/**
 * A pretend household for demo mode and for testing the map without hardware.
 *
 * People walk between rooms through the doorways that routing.ts guesses,
 * stop for a while, and sometimes rest for minutes. Now and then they take
 * the stairs to another floor and come back later. While resting, the radar
 * loses them (the LD2450 tracks motion, so a still body fades out), which
 * shows the "phone only" case. Now and then an unknown visitor comes in,
 * wanders through a few rooms and leaves again: the "radar only" case.
 *
 * `snapshot()` gives the true positions. `raw()` gives what the sensors would
 * report instead: each phone's room as Bermuda sees it (a few seconds late)
 * and noisy LD2450 readings with the odd dropout, so demo mode runs through
 * the real fusion pipeline.
 */

export interface SimulatorOptions {
  config: HomeConfig;
  /** Floor people start on, and visitors stay on. Defaults to the main floor, else the floor with most rooms. */
  floorId?: string;
  /**
   * Let household members take the stairs to other floors. Floors are joined
   * through a room called stairs, landing or hallway on each. Default true.
   */
  allFloors?: boolean;
  seed?: number;
  /** Epoch ms of the first snapshot. */
  startTime?: number;
  /** Include the occasional unknown visitor. Default true. */
  visitor?: boolean;
  /** Standard deviation of radar position noise. Default 35 mm. */
  radarNoiseMm?: number;
  /** Chance that a radar misses a target it should see, per reading. Default 0.05. */
  radarDropout?: number;
}

export interface Simulator {
  /** The floor people start on; null when no floor has rooms. */
  readonly floorId: string | null;
  readonly time: number;
  /** Advances the simulation and returns the new snapshot. */
  step(dtMs: number): Snapshot;
  /** Advances the simulation without building a snapshot. */
  advance(dtMs: number): void;
  /** True positions. */
  snapshot(): Snapshot;
  /** What the phones and radars report right now (see above). */
  raw(): FusionInput;
}

/** After this long without moving, the radar stops seeing a resting person. */
export const RADAR_DROP_AFTER_MS = 20_000;
/** Bermuda takes this long to notice a phone changed room. */
export const BERMUDA_LAG_MS = 4_000;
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
  /** Set on the way to the stairs: where to go on the other floor. */
  upstairs?: { floorId: string; room: Room };
}

type Activity = Walking | Dwelling;

interface Agent {
  trackId: string;
  personId: string | null;
  visitor: boolean;
  present: boolean;
  floorId: string;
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
  /** Bermuda: the room it reports, and the room the phone has been in since `seenSince`. */
  phoneFloorId: string;
  phoneRoomId: string;
  phoneSince: number;
  seenFloorId: string;
  seenRoomId: string;
  seenSince: number;
}

export function pickSimulationFloor(config: HomeConfig): Floor | undefined {
  const withRooms = config.floors.filter((f) => f.rooms.length > 0);
  return (
    withRooms.find((f) => f.level === 0) ??
    [...withRooms].sort((a, b) => b.rooms.length - a.rooms.length)[0]
  );
}

/**
 * Where the stairs come out on a floor: a room called stairs, else a landing,
 * else a hallway. Floors without one aren't walked to.
 */
export function stairsRoom(floor: Floor): Room | undefined {
  for (const pattern of [/stair|escaler/i, /landing|rellano/i, /hall|pasillo/i]) {
    const room = floor.rooms.find((r) => pattern.test(r.name));
    if (room) return room;
  }
  return undefined;
}

/** Chance of heading to another floor when picking the next room: from the start floor, and back to it. */
const GO_UPSTAIRS = 0.15;
const GO_BACK = 0.35;

export function createSimulator(options: SimulatorOptions): Simulator {
  const start = options.floorId
    ? options.config.floors.find((f) => f.id === options.floorId && f.rooms.length > 0)
    : pickSimulationFloor(options.config);
  const random = createRandom(options.seed ?? 1);
  const noise = options.radarNoiseMm ?? 35;
  let time = options.startTime ?? 0;
  let visitCount = 0;

  if (!start) {
    return {
      floorId: null,
      get time() {
        return time;
      },
      step(dtMs) {
        time += Math.max(0, dtMs);
        return { ts: time, tracks: [] };
      },
      advance(dtMs) {
        time += Math.max(0, dtMs);
      },
      snapshot: () => ({ ts: time, tracks: [] }),
      raw: () => ({ ts: time, phones: [], radars: [] }),
    };
  }

  // Household members also use the other floors joined to this one by stairs.
  const linked =
    (options.allFloors ?? true) && stairsRoom(start)
      ? options.config.floors.filter((f) => f.rooms.length > 0 && stairsRoom(f))
      : [start];
  const floors = linked.includes(start) ? linked : [start, ...linked];
  const floorById = new Map(floors.map((f) => [f.id, f]));
  const graphs = new Map(floors.map((f) => [f.id, buildRoomGraph(f)]));
  const floorOf = (agent: Agent) => floorById.get(agent.floorId)!;
  const roomOf = (agent: Agent) => floorOf(agent).rooms.find((r) => r.id === agent.roomId);

  const agents: Agent[] = options.config.people.map((person) => {
    const room = random.pick(start.rooms);
    return {
      trackId: `person:${person.id}`,
      personId: person.id,
      visitor: false,
      present: true,
      floorId: start.id,
      position: randomPointInRoom(room, random),
      roomId: room.id,
      targetRoomId: room.id,
      activity: dwell(time, random, false, 2_000, 8_000),
      motion: undefined,
      roomsLeft: 0,
      leaving: false,
      entryRoomId: room.id,
      absentUntil: 0,
      phoneFloorId: start.id,
      phoneRoomId: room.id,
      phoneSince: time,
      seenFloorId: start.id,
      seenRoomId: room.id,
      seenSince: time,
    };
  });
  if (options.visitor ?? true) {
    // Visitors stay on the floor they came in on.
    agents.push({
      trackId: "unknown:0",
      personId: null,
      visitor: true,
      present: false,
      floorId: start.id,
      position: roomCentre(start.rooms[0]!),
      roomId: start.rooms[0]!.id,
      targetRoomId: start.rooms[0]!.id,
      activity: dwell(time, random, false, 0, 0),
      motion: undefined,
      roomsLeft: 0,
      leaving: false,
      entryRoomId: start.rooms[0]!.id,
      absentUntil: time + random.range(10_000, 20_000),
      phoneFloorId: start.id,
      phoneRoomId: start.rooms[0]!.id,
      phoneSince: time,
      seenFloorId: start.id,
      seenRoomId: start.rooms[0]!.id,
      seenSince: time,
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
      if (agent.personId) followPhone(agent);
    }
  };

  /** Bermuda reports a new room once the phone has been in it for a few seconds. */
  const followPhone = (agent: Agent) => {
    if (agent.roomId !== agent.seenRoomId || agent.floorId !== agent.seenFloorId) {
      agent.seenFloorId = agent.floorId;
      agent.seenRoomId = agent.roomId;
      agent.seenSince = time;
    }
    const moved = agent.seenRoomId !== agent.phoneRoomId || agent.seenFloorId !== agent.phoneFloorId;
    if (moved && time - agent.seenSince >= BERMUDA_LAG_MS) {
      agent.phoneFloorId = agent.seenFloorId;
      agent.phoneRoomId = agent.seenRoomId;
      agent.phoneSince = time;
    }
  };

  const radarLost = (agent: Agent) =>
    agent.activity.kind === "dwelling" && agent.activity.rest && time - agent.activity.restStart >= RADAR_DROP_AFTER_MS;

  const raw = (): FusionInput => {
    const dropout = options.radarDropout ?? 0.05;
    const phones = agents
      .filter((a) => a.personId)
      .map((a) => ({ personId: a.personId!, floorId: a.phoneFloorId, roomId: a.phoneRoomId, since: a.phoneSince }));
    const radars: RadarFrame[] = [];
    for (const f of options.config.floors) {
      for (const sensor of f.sensors) {
        const targets = agents
          .filter((a) => a.present && a.floorId === f.id && !radarLost(a) && roomAt(f, a.position)?.id === sensor.roomId && inRadarView(a.position, sensor))
          .filter(() => !random.chance(dropout))
          .sort((a, b) => distance(a.position, sensor.pose) - distance(b.position, sensor.pose))
          .slice(0, 3)
          .map((a, i) => {
            const local = floorToRadar(a.position, sensor);
            return { index: i + 1, x: Math.round(local.x + random.gaussian(noise)), y: Math.round(local.y + random.gaussian(noise)) };
          });
        radars.push({ id: sensor.entityPrefix, available: true, updatedAt: time, targets });
      }
    }
    return { ts: time, phones, radars };
  };

  const arriveVisitor = (agent: Agent) => {
    visitCount += 1;
    const entry =
      start.rooms.find((r) => /entry|entrance|foyer|hall|front|recibidor|pasillo/i.test(r.name)) ??
      random.pick(start.rooms);
    agent.trackId = `unknown:${visitCount}`;
    agent.present = true;
    agent.floorId = start.id;
    agent.position = randomPointInRoom(entry, random);
    agent.roomId = entry.id;
    agent.targetRoomId = entry.id;
    agent.roomsLeft = random.int(1, 3);
    agent.leaving = false;
    agent.entryRoomId = entry.id;
    agent.motion = undefined;
    startWalkTo(agent, pickNextRoom(agent).room);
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
      const here = roomAt(floorOf(agent), agent.position);
      if (here) agent.roomId = here.id;
      if (activity.path.length === 0) {
        if (activity.resume) agent.activity = activity.resume;
        else if (activity.upstairs) climb(agent, activity.upstairs.floorId, activity.upstairs.room);
        else arrive(agent);
      }
      return;
    }

    if (time >= activity.until) {
      if (agent.visitor && agent.roomsLeft <= 0) {
        // Head back out the way they came in.
        agent.leaving = true;
        const entry = start.rooms.find((r) => r.id === agent.entryRoomId) ?? start.rooms[0]!;
        startWalkTo(agent, entry);
        return;
      }
      const next = pickNextRoom(agent);
      startWalkTo(agent, next.room, next.floorId);
      return;
    }
    if (!activity.rest && time >= activity.nextFidgetAt) {
      const room = roomOf(agent);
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

  /** Up or down the stairs: from this floor's stairs room to the other floor's, then on to the room they're going to. */
  const climb = (agent: Agent, floorId: string, room: Room) => {
    const floor = floorById.get(floorId)!;
    const stairs = stairsRoom(floor) ?? room;
    agent.floorId = floor.id;
    agent.position = randomPointInRoom(stairs, random);
    agent.roomId = stairs.id;
    startWalkTo(agent, room);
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

  const pickNextRoom = (agent: Agent): { floorId: string; room: Room } => {
    let floor = floorOf(agent);
    const others = floors.filter((f) => f.id !== floor.id);
    if (!agent.visitor && others.length > 0 && random.chance(floor.id === start.id ? GO_UPSTAIRS : GO_BACK)) {
      floor = floor.id === start.id ? random.pick(others) : start;
      return { floorId: floor.id, room: random.pick(floor.rooms) };
    }
    const rooms = floor.rooms.filter((r) => r.id !== agent.roomId);
    return { floorId: floor.id, room: rooms.length > 0 ? random.pick(rooms) : floor.rooms[0]! };
  };

  const startWalkTo = (agent: Agent, room: Room, floorId = agent.floorId) => {
    const floor = floorOf(agent);
    // Another floor: walk to the stairs first.
    const goal = floorId === agent.floorId ? room : (stairsRoom(floor) ?? room);
    // No chain of touching rooms: walk straight there.
    const doorways = findRoute(graphs.get(floor.id)!, agent.roomId, goal.id) ?? [];
    agent.targetRoomId = goal.id;
    agent.activity = {
      kind: "walking",
      path: keepInsideRooms(floor, agent.position, [...doorways, randomPointInRoom(goal, random)]),
      speed: random.range(...WALK_SPEED_MM_PER_MS),
      ...(floorId !== agent.floorId ? { upstairs: { floorId, room } } : {}),
    };
  };

  const advanceBy = (dtMs: number) => {
    let remaining = Math.max(0, dtMs);
    while (remaining > 0) {
      const chunk = Math.min(MAX_STEP_MS, remaining);
      advance(chunk);
      remaining -= chunk;
    }
  };

  const snapshot = (): Snapshot => {
    const tracks: Track[] = [];
    for (const agent of agents) {
      if (!agent.present) continue;
      agent.motion = updateMotion(agent.motion, agent.position, time);
      const lost = radarLost(agent);
      if (agent.visitor && lost) continue;
      const room = roomOf(agent);
      const source: TrackSource = agent.visitor ? "radar" : lost ? "phone" : "phone+radar";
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
        floorId: agent.floorId,
        roomId: room?.id ?? null,
        position,
        source,
        motion: agent.motion.info,
      });
    }
    return { ts: time, tracks };
  };

  return {
    floorId: start.id,
    get time() {
      return time;
    },
    step(dtMs: number) {
      advanceBy(dtMs);
      return snapshot();
    },
    advance: advanceBy,
    snapshot,
    raw,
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
