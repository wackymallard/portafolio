import { distance, distanceToPolygonEdge, type Point } from "../geometry/index";
import type { RadarFrame } from "../home/types";
import { DEFAULT_MOTION, updateMotion, type MotionTrackerOptions, type MotionTrackerState } from "../motion/index";
import type { MotionInfo, Snapshot, Track } from "../plan/presence";
import { roomAt, roomCentre } from "../plan/queries";
import type { Floor, Room } from "../plan/types";
import { DEFAULT_SMOOTHING, smoothPosition, type SmoothingOptions, type SmoothState } from "../smoothing/index";
import { inRadarView, radarToFloor } from "../transform/index";

/**
 * Sensor fusion: phones say which room someone is in, radars say where bodies
 * are. This turns both into one dot per person, plus unknown dots.
 *
 * 1. Every radar reading is placed on the plan. Readings outside every room
 *    are dropped; a reading in a room whose own radar covers that spot is left
 *    to that radar (another radar seeing through a doorway or a thin wall
 *    would only make a duplicate). Readings of two radars within `mergeMm`
 *    are one body.
 * 2. Bodies are tracked from frame to frame: each reading goes to the body
 *    whose path it best continues (where the body would be by now if it kept
 *    walking the same way), within a gate that grows with the time since the
 *    body was last seen. A body is kept for `coastMs` after the radar stops
 *    seeing it, so a dropout doesn't change its identity.
 * 3. A body is named after a person only in the room their phone is in. When
 *    a phone arrives in a room, it takes the body that came in about
 *    `phoneLagMs` earlier (Bermuda is a few seconds late), not one that has
 *    been there all along (a dog, say).
 * 4. A named body that walks out of that room keeps its name for
 *    `labelGraceMs` while Bermuda catches up. It loses it at once if the
 *    phone reports some other room (also when the body never moved: then it
 *    was someone else all along), or if someone else's phone reports the
 *    body's room and came in when the body did. Once it loses its name it's
 *    unknown: the person's phone stayed behind.
 * 5. When the radar loses a person (the LD2450 misses people who sit still),
 *    their dot stays where it last saw them for as long as their phone stays
 *    in that room. A reading right by that spot is them getting up, unless it
 *    clearly continues another body's path; otherwise only a body close to
 *    that spot takes their name back, and never one the radar was already
 *    seeing at the same time. So a dog walking about the room doesn't steal
 *    it, even when the radar misses the dog just as they get up.
 * 6. Someone whose phone is in a room where the radar hasn't seen them is
 *    drawn at the room's centre ("phone only").
 * 7. Any other body becomes an unknown person once it has been seen twice, so
 *    one-off ghost readings never show, and stops showing a second after the
 *    radar last saw it, so no "?" lingers where nobody is.
 */

export interface PhoneRoom {
  personId: string;
  /** Null when the phone isn't in a room on the plan: away, not seen, or an area you haven't drawn. */
  floorId: string | null;
  roomId: string | null;
  /** Epoch ms when the phone's room last changed, if known (Home Assistant's last_changed). */
  since?: number | null;
}

export interface FusionInput {
  /** Epoch ms. */
  ts: number;
  phones: PhoneRoom[];
  radars: RadarFrame[];
}

export interface FusionOptions {
  /** Readings of different radars closer than this are the same body. */
  mergeMm: number;
  /** A reading this close to a body belongs to it, plus `maxSpeedMmPerMs` × time since it was seen. */
  gateMm: number;
  maxSpeedMmPerMs: number;
  maxGateMm: number;
  /** How long a body stays after the radar stops seeing it. */
  coastMs: number;
  /** Times a new body must be seen before it shows as an unknown person. */
  confirmHits: number;
  /**
   * An unknown body the radar hasn't seen for this long is hidden while it
   * coasts (it is still tracked), so no "?" lingers where nobody is.
   */
  unknownShowMs: number;
  /** How close a body must be to where the radar lost someone to take their name back. */
  reacquireMm: number;
  /**
   * A reading this close to where the radar lost someone sitting still is
   * them getting up, unless it continues another body's path at least
   * `getUpBiasMm` better (a dog walking past the sofa keeps its own reading).
   */
  getUpMm: number;
  getUpBiasMm: number;
  /** How long a named body keeps its name outside its person's phone room. */
  labelGraceMs: number;
  /**
   * About how late Bermuda reports a new room. A phone that changed room at
   * `since` most likely walked in this long before, so that is the body to
   * look for.
   */
  phoneLagMs: number;
  /** Readings this close outside a room (inside a wall) count as in it. */
  wallToleranceMm: number;
  smoothing: SmoothingOptions;
  motion: MotionTrackerOptions;
}

export const DEFAULT_FUSION: FusionOptions = {
  mergeMm: 300,
  gateMm: 700,
  maxSpeedMmPerMs: 2.5,
  maxGateMm: 2500,
  coastMs: 3000,
  confirmHits: 2,
  unknownShowMs: 1000,
  reacquireMm: 1500,
  getUpMm: 700,
  getUpBiasMm: 300,
  labelGraceMs: 20_000,
  phoneLagMs: 4_000,
  wallToleranceMm: 300,
  smoothing: DEFAULT_SMOOTHING,
  motion: DEFAULT_MOTION,
};

/** One body seen by the radars this frame, on the plan. */
export interface Detection {
  floorId: string;
  roomId: string;
  at: Point;
  /** The radars that saw it (several when readings were merged). */
  sensorIds: string[];
  /**
   * When the radar last changed its reading (Home Assistant's last_updated),
   * or null if unknown. Home Assistant keeps the last value, so the same
   * reading can be read many times; only a new one counts as seeing it again.
   */
  readAt: number | null;
}

interface Body {
  n: number;
  floorId: string;
  roomId: string;
  /** When it came into its current room. */
  roomSince: number;
  /** Last reading, unsmoothed. */
  raw: Point;
  /** Estimated walking velocity, mm per ms, used to guess where it is next frame. */
  velocity: Point;
  smooth: SmoothState;
  motion: MotionTrackerState;
  /** Readings it has had (new ones only, see Detection.readAt). */
  hits: number;
  lastReadAt: number | null;
  firstSeen: number;
  lastSeen: number;
  personId: string | null;
  /** When it left (or its person's phone left) the person's phone room; null while inside it. */
  outsideSince: number | null;
}

interface Held {
  floorId: string;
  roomId: string;
  position: Point;
  /** When the person stopped moving (or the radar last saw them). */
  stillSince: number;
  /** When the radar last saw their body. Bodies it saw at the same time are someone else. */
  lostAt: number;
}

interface PersonState {
  roomKey: string | null;
  roomSince: number;
  /** When this engine saw the phone's room change (roomSince is Home Assistant's, a little earlier). */
  changedAt: number;
  held: Held | null;
  motion: MotionTrackerState | undefined;
}

const keyOf = (floorId: string | null, roomId: string | null) => (floorId && roomId ? `${floorId}/${roomId}` : null);

/** The room a reading is in, allowing for wall thickness. */
function roomFor(floor: Floor, p: Point, toleranceMm: number): Room | undefined {
  const inside = roomAt(floor, p);
  if (inside) return inside;
  let best: Room | undefined;
  let bestDistance = toleranceMm;
  for (const room of floor.rooms) {
    const d = distanceToPolygonEdge(p, room.polygon);
    if (d <= bestDistance) {
      best = room;
      bestDistance = d;
    }
  }
  return best;
}

/** Steps 1 and the merge: every radar reading on the plan, one detection per body. */
export function collectDetections(floors: readonly Floor[], radars: readonly RadarFrame[], options: FusionOptions = DEFAULT_FUSION): Detection[] {
  const frames = new Map(radars.map((f) => [f.id, f]));
  const working = (sensorPrefix: string) => frames.get(sensorPrefix)?.available === true;
  const detections: Detection[] = [];
  for (const floor of floors) {
    const onFloor: Detection[] = [];
    for (const sensor of floor.sensors) {
      const frame = frames.get(sensor.entityPrefix);
      if (!frame?.available) continue;
      for (const target of frame.targets) {
        const at = radarToFloor(target, sensor);
        const room = roomFor(floor, at, options.wallToleranceMm);
        if (!room) continue;
        if (room.id !== sensor.roomId) {
          const owned = floor.sensors.some(
            (other) => other !== sensor && other.roomId === room.id && working(other.entityPrefix) && inRadarView(at, other),
          );
          if (owned) continue;
        }
        // Merge with a reading of another radar that is close enough.
        const twin = onFloor.find((d) => !d.sensorIds.includes(sensor.id) && distance(d.at, at) <= options.mergeMm);
        if (twin) {
          const k = twin.sensorIds.length;
          twin.at = { x: (twin.at.x * k + at.x) / (k + 1), y: (twin.at.y * k + at.y) / (k + 1) };
          twin.sensorIds.push(sensor.id);
          if (twin.readAt !== null) twin.readAt = frame.updatedAt === null ? null : Math.max(twin.readAt, frame.updatedAt);
          twin.roomId = roomFor(floor, twin.at, options.wallToleranceMm)?.id ?? twin.roomId;
        } else {
          onFloor.push({ floorId: floor.id, roomId: room.id, at, sensorIds: [sensor.id], readAt: frame.updatedAt });
        }
      }
    }
    detections.push(...onFloor);
  }
  return detections;
}

/**
 * The best way to give each person one of the candidate bodies: as many
 * people as possible get one, then the smallest total cost. Rooms hold a
 * handful of people at most, so trying every assignment is fine.
 */
function assign(costs: (number | null)[][]): (number | null)[] {
  const people = costs.length;
  let best: { count: number; cost: number; pick: (number | null)[] } = { count: 0, cost: 0, pick: costs.map(() => null) };
  const pick: (number | null)[] = [];
  const used = new Set<number>();
  const walk = (i: number, count: number, cost: number) => {
    if (i === people) {
      if (count > best.count || (count === best.count && cost < best.cost)) best = { count, cost, pick: [...pick] };
      return;
    }
    const row = costs[i]!;
    for (let j = 0; j < row.length; j++) {
      const c = row[j];
      if (c === null || c === undefined || used.has(j)) continue;
      used.add(j);
      pick.push(j);
      walk(i + 1, count + 1, cost + c);
      pick.pop();
      used.delete(j);
    }
    pick.push(null);
    walk(i + 1, count, cost);
    pick.pop();
  };
  walk(0, 0, 0);
  return best.pick;
}

export class FusionEngine {
  private floors: Floor[] = [];
  private bodies: Body[] = [];
  private people = new Map<string, PersonState>();
  private counter = 0;
  private lastTs = -Infinity;
  private readonly options: FusionOptions;

  constructor(options: Partial<FusionOptions> = {}) {
    this.options = { ...DEFAULT_FUSION, ...options };
  }

  /** The plan to fuse on. Bodies on floors that are gone are dropped. */
  setFloors(floors: readonly Floor[]): void {
    this.floors = [...floors];
    const ids = new Set(floors.map((f) => f.id));
    this.bodies = this.bodies.filter((b) => ids.has(b.floorId));
  }

  /** When a body or a name will expire if nothing new arrives: call step again then. */
  nextWakeAt(): number | null {
    let next: number | null = null;
    const consider = (t: number) => {
      if (next === null || t < next) next = t;
    };
    for (const body of this.bodies) {
      consider(body.lastSeen + this.options.coastMs + 1);
      if (body.personId && body.outsideSince !== null) consider(body.outsideSince + this.options.labelGraceMs + 1);
      // An unknown dot hides once the radar hasn't seen it for a moment.
      const shown = !body.personId && body.hits >= this.options.confirmHits;
      if (shown && body.lastSeen + this.options.unknownShowMs >= this.lastTs) consider(body.lastSeen + this.options.unknownShowMs + 1);
    }
    return next;
  }

  step(input: FusionInput): Snapshot {
    const { ts } = input;
    this.lastTs = ts;
    const o = this.options;
    const phones = new Map(input.phones.map((p) => [p.personId, p]));

    // People whose phone changed room lose a held position from the old room.
    for (const phone of input.phones) {
      const key = keyOf(phone.floorId, phone.roomId);
      const state = this.people.get(phone.personId);
      if (!state) {
        this.people.set(phone.personId, { roomKey: key, roomSince: phone.since ?? ts, changedAt: ts, held: null, motion: undefined });
      } else if (state.roomKey !== key) {
        state.roomKey = key;
        state.roomSince = phone.since ?? ts;
        state.changedAt = ts;
        if (state.held && keyOf(state.held.floorId, state.held.roomId) !== key) state.held = null;
      }
    }
    for (const id of [...this.people.keys()]) if (!phones.has(id)) this.people.delete(id);

    // 1–2. Readings → bodies.
    const detections = collectDetections(this.floors, input.radars, o);
    const pairs: { body: Body; det: Detection; d: number }[] = [];
    for (const body of this.bodies) {
      const dt = Math.max(0, ts - body.lastSeen);
      const gate = Math.min(o.maxGateMm, o.gateMm + o.maxSpeedMmPerMs * dt);
      // Where it should be by now if it kept walking the same way (for a second at most).
      const ahead = Math.min(dt, 1000);
      const expected = { x: body.raw.x + body.velocity.x * ahead, y: body.raw.y + body.velocity.y * ahead };
      for (const det of detections) {
        if (det.floorId !== body.floorId) continue;
        if (distance(body.raw, det.at) > gate) continue;
        pairs.push({ body, det, d: distance(expected, det.at) });
      }
    }
    // Someone the radar lost sitting still, getting up: a reading right by
    // where they were. It goes to them unless it continues a body's path
    // clearly better (when the radar misses the dog for a moment, the dog's
    // body would otherwise take their reading, and the dog's next one theirs).
    const getUps: { personId: string; det: Detection; d: number }[] = [];
    for (const phone of input.phones) {
      const held = this.people.get(phone.personId)?.held;
      if (!held || held.floorId !== phone.floorId || held.roomId !== phone.roomId) continue;
      for (const det of detections) {
        if (det.floorId !== held.floorId || det.roomId !== held.roomId) continue;
        const d = distance(held.position, det.at);
        if (d <= o.getUpMm) getUps.push({ personId: phone.personId, det, d: d + o.getUpBiasMm });
      }
    }
    const matches = [...pairs, ...getUps].sort((a, b) => a.d - b.d);
    const matchedBodies = new Set<Body>();
    const usedDetections = new Set<Detection>();
    const gotUp = new Map<Detection, string>();
    for (const match of matches) {
      const { det } = match;
      if (usedDetections.has(det)) continue;
      if (!("body" in match)) {
        if ([...gotUp.values()].includes(match.personId)) continue;
        usedDetections.add(det);
        gotUp.set(det, match.personId);
        continue;
      }
      const { body } = match;
      if (matchedBodies.has(body)) continue;
      matchedBodies.add(body);
      usedDetections.add(det);
      const dt = ts - body.lastSeen;
      if (dt > 0 && dt <= 1000) {
        const cap = o.maxSpeedMmPerMs;
        const vx = Math.max(-cap, Math.min(cap, (det.at.x - body.raw.x) / dt));
        const vy = Math.max(-cap, Math.min(cap, (det.at.y - body.raw.y) / dt));
        body.velocity = { x: body.velocity.x * 0.5 + vx * 0.5, y: body.velocity.y * 0.5 + vy * 0.5 };
      } else {
        body.velocity = { x: 0, y: 0 };
      }
      body.raw = det.at;
      if (det.roomId !== body.roomId) {
        body.roomId = det.roomId;
        body.roomSince = ts;
      }
      body.smooth = smoothPosition(body.smooth, det.at, ts, o.smoothing);
      body.motion = updateMotion(body.motion, body.smooth.position, ts, o.motion);
      if (det.readAt === null || body.lastReadAt === null || det.readAt > body.lastReadAt) body.hits += 1;
      body.lastReadAt = det.readAt;
      body.lastSeen = ts;
    }
    for (const det of detections) {
      const personId = gotUp.get(det) ?? null;
      if (usedDetections.has(det) && !personId) continue;
      if (personId) {
        const state = this.people.get(personId);
        if (state) state.held = null;
      }
      this.counter += 1;
      this.bodies.push({
        n: this.counter,
        floorId: det.floorId,
        roomId: det.roomId,
        roomSince: ts,
        raw: det.at,
        velocity: { x: 0, y: 0 },
        smooth: { position: det.at, t: ts },
        motion: updateMotion(undefined, det.at, ts, o.motion),
        hits: 1,
        lastReadAt: det.readAt,
        firstSeen: ts,
        lastSeen: ts,
        personId,
        outsideSince: null,
      });
    }
    // Bodies the radar has lost for good. A named one in its person's phone
    // room leaves them where it was last seen.
    this.bodies = this.bodies.filter((body) => {
      if (ts - body.lastSeen <= o.coastMs) return true;
      const phone = body.personId ? phones.get(body.personId) : undefined;
      if (phone && phone.floorId === body.floorId && phone.roomId === body.roomId) this.holdAt(phone.personId, body);
      return false;
    });

    // 3. Names: keep them in the phone's room, drop them after the grace period outside it.
    for (const body of this.bodies) {
      if (!body.personId) continue;
      const phone = phones.get(body.personId);
      const inRoom = phone !== undefined && phone.floorId === body.floorId && phone.roomId === body.roomId;
      if (inRoom) {
        body.outsideSince = null;
      } else {
        body.outsideSince ??= ts;
        // The grace covers Bermuda being late. If the phone has reported
        // another room since the body left (or by leaving made the body
        // outside), the phone went somewhere else. A phone in no room keeps
        // the grace: Bermuda just doesn't know where it is for a moment.
        const state = this.people.get(body.personId);
        const phoneMovedElsewhere = state !== undefined && state.roomKey !== null && state.changedAt >= body.outsideSince;
        if (!phone || phoneMovedElsewhere || ts - body.outsideSince > o.labelGraceMs || this.claimedByOther(body, phones)) {
          body.personId = null;
          body.outsideSince = null;
        }
      }
    }

    // 4. People without a body take one in their phone's room.
    const named = new Set(this.bodies.filter((b) => b.personId).map((b) => b.personId!));
    const waiting = new Map<string, string[]>();
    for (const phone of input.phones) {
      const key = keyOf(phone.floorId, phone.roomId);
      if (!key || named.has(phone.personId)) continue;
      waiting.set(key, [...(waiting.get(key) ?? []), phone.personId]);
    }
    for (const [key, personIds] of waiting) {
      const candidates = this.bodies.filter(
        (b) => !b.personId && b.lastSeen === ts && keyOf(b.floorId, b.roomId) === key,
      );
      if (candidates.length === 0) continue;
      const costs = personIds.map((personId) => {
        const state = this.people.get(personId);
        const held = state?.held && keyOf(state.held.floorId, state.held.roomId) === key ? state.held : null;
        const arrived = (state?.roomSince ?? ts) - o.phoneLagMs;
        return candidates.map((body) => {
          if (held) {
            // A body the radar saw while it still saw them is someone else (a dog, say).
            if (body.firstSeen <= held.lostAt) return null;
            // Only a body near the spot where the radar lost them is them.
            const d = distance(held.position, body.smooth.position);
            return d <= o.reacquireMm ? d : null;
          }
          if (body.hits < o.confirmHits) return null;
          // Prefer the body that came in when the phone did (allowing for
          // Bermuda being late), not one that has been in the room all along
          // (a dog, say). 1 s counts like 100 mm.
          return Math.abs(body.roomSince - arrived) / 10;
        });
      });
      const picks = assign(costs);
      picks.forEach((j, i) => {
        if (j === null) return;
        const body = candidates[j]!;
        const personId = personIds[i]!;
        body.personId = personId;
        body.outsideSince = null;
        const state = this.people.get(personId);
        if (state) state.held = null;
      });
    }

    // 5–6. Tracks.
    const tracks: Track[] = [];
    for (const phone of input.phones) {
      const state = this.people.get(phone.personId)!;
      const body = this.bodies.find((b) => b.personId === phone.personId);
      const id = `person:${phone.personId}`;
      if (body) {
        state.motion = updateMotion(state.motion, body.smooth.position, ts, o.motion);
        tracks.push({
          id,
          personId: phone.personId,
          floorId: body.floorId,
          roomId: body.roomId,
          position: body.smooth.position,
          source: "phone+radar",
          motion: state.motion.info,
        });
        continue;
      }
      const room = this.roomOf(phone.floorId, phone.roomId);
      if (!room) continue;
      const held = state.held;
      if (held && held.floorId === phone.floorId && held.roomId === phone.roomId) {
        const motion: MotionInfo = { state: "still", since: held.stillSince };
        tracks.push({ id, personId: phone.personId, floorId: held.floorId, roomId: held.roomId, position: held.position, source: "phone+radar", motion, held: true });
        continue;
      }
      state.motion = undefined;
      tracks.push({
        id,
        personId: phone.personId,
        floorId: phone.floorId!,
        roomId: room.id,
        position: roomCentre(room),
        source: "phone",
        motion: { state: "still", since: state.roomSince },
      });
    }
    for (const body of this.bodies) {
      if (body.personId || body.hits < o.confirmHits || ts - body.lastSeen > o.unknownShowMs) continue;
      tracks.push({
        id: `unknown:${body.n}`,
        personId: null,
        floorId: body.floorId,
        roomId: body.roomId,
        position: body.smooth.position,
        source: "radar",
        motion: body.motion.info,
      });
    }
    return { ts, tracks };
  }

  /**
   * A named body outside its person's phone room is more likely someone else
   * whose phone already says this room, who the radar isn't seeing, and who
   * walked in when the body did.
   */
  private claimedByOther(body: Body, phones: Map<string, PhoneRoom>): boolean {
    for (const phone of phones.values()) {
      if (phone.personId === body.personId || phone.floorId !== body.floorId || phone.roomId !== body.roomId) continue;
      if (this.bodies.some((b) => b.personId === phone.personId)) continue;
      const state = this.people.get(phone.personId);
      if (!state || state.held) continue;
      if (Math.abs(body.roomSince - (state.roomSince - this.options.phoneLagMs)) <= this.options.phoneLagMs) return true;
    }
    return false;
  }

  private holdAt(personId: string, body: Body): void {
    const state = this.people.get(personId);
    if (!state) return;
    const info = state.motion?.info ?? body.motion.info;
    state.held = {
      floorId: body.floorId,
      roomId: body.roomId,
      position: body.smooth.position,
      stillSince: info.state === "still" ? info.since : body.lastSeen,
      lostAt: body.lastSeen,
    };
    state.motion = undefined;
  }

  private roomOf(floorId: string | null, roomId: string | null): Room | undefined {
    if (!floorId || !roomId) return undefined;
    return this.floors.find((f) => f.id === floorId)?.rooms.find((r) => r.id === roomId);
  }
}
