import { distance, type Point } from "../geometry/index";
import type { MotionInfo, TrackSource } from "../plan/presence";

/* ------------------------------------------------------------------------ */
/* Render interpolation                                                       */
/* ------------------------------------------------------------------------ */

export interface DampState {
  position: Point;
  velocity: Point;
}

/**
 * Critically damped spring towards a moving target (the same maths as
 * Unity's SmoothDamp). Positions arrive a few times a second; this turns them
 * into continuous motion without overshoot or the stop-start look of
 * restarting an ease on every update.
 *
 * @param smoothTimeMs roughly the time to cover most of the distance
 */
export function smoothDamp(
  state: DampState,
  target: Point,
  dtMs: number,
  smoothTimeMs: number,
  maxSpeedMmPerMs = Infinity,
): DampState {
  if (dtMs <= 0) return state;
  const smoothTime = Math.max(1, smoothTimeMs);
  const omega = 2 / smoothTime;
  const x = omega * dtMs;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

  let changeX = state.position.x - target.x;
  let changeY = state.position.y - target.y;
  const maxChange = maxSpeedMmPerMs * smoothTime;
  const changeLength = Math.hypot(changeX, changeY);
  if (changeLength > maxChange) {
    changeX = (changeX / changeLength) * maxChange;
    changeY = (changeY / changeLength) * maxChange;
  }
  const clampedTarget = { x: state.position.x - changeX, y: state.position.y - changeY };

  const tempX = (state.velocity.x + omega * changeX) * dtMs;
  const tempY = (state.velocity.y + omega * changeY) * dtMs;
  let vx = (state.velocity.x - omega * tempX) * exp;
  let vy = (state.velocity.y - omega * tempY) * exp;
  let px = clampedTarget.x + (changeX + tempX) * exp;
  let py = clampedTarget.y + (changeY + tempY) * exp;

  // Never overshoot the original target.
  const toTargetX = target.x - state.position.x;
  const toTargetY = target.y - state.position.y;
  if (toTargetX * (px - target.x) + toTargetY * (py - target.y) > 0) {
    px = target.x;
    py = target.y;
    vx = 0;
    vy = 0;
  }
  return { position: { x: px, y: py }, velocity: { x: vx, y: vy } };
}

/** True once a damped value has effectively arrived. */
export function isSettled(state: DampState, target: Point, epsilonMm = 1): boolean {
  return (
    distance(state.position, target) < epsilonMm &&
    Math.hypot(state.velocity.x, state.velocity.y) < epsilonMm / 1000
  );
}

/* ------------------------------------------------------------------------ */
/* Trails                                                                     */
/* ------------------------------------------------------------------------ */

export interface TrailPoint extends Point {
  t: number;
}

export interface TrailOptions {
  /** How long a point stays visible. */
  durationMs: number;
  /** Skip points closer than this to the previous one. */
  minStepMm: number;
  /** Hard cap on stored points. */
  maxPoints: number;
}

export const DEFAULT_TRAIL: TrailOptions = { durationMs: 5000, minStepMm: 60, maxPoints: 80 };

/** Adds a point (if it moved far enough) and drops expired ones. Returns a new array. */
export function pushTrail(
  trail: readonly TrailPoint[],
  p: Point,
  now: number,
  options: TrailOptions = DEFAULT_TRAIL,
): TrailPoint[] {
  const fresh = pruneTrail(trail, now, options);
  const last = fresh[fresh.length - 1];
  if (!last || distance(last, p) >= options.minStepMm) {
    fresh.push({ x: p.x, y: p.y, t: now });
  }
  return fresh.length > options.maxPoints ? fresh.slice(fresh.length - options.maxPoints) : fresh;
}

export function pruneTrail(
  trail: readonly TrailPoint[],
  now: number,
  options: TrailOptions = DEFAULT_TRAIL,
): TrailPoint[] {
  return trail.filter((p) => now - p.t <= options.durationMs);
}

/** 1 for a brand-new point, falling to 0 as it expires. */
export function trailOpacity(point: TrailPoint, now: number, options: TrailOptions = DEFAULT_TRAIL): number {
  return Math.max(0, 1 - (now - point.t) / options.durationMs);
}

/* ------------------------------------------------------------------------ */
/* Walking / Still                                                            */
/* ------------------------------------------------------------------------ */

export interface MotionTrackerOptions {
  /** Moving further than this from the anchor counts as walking. */
  stillRadiusMm: number;
  /** How long without leaving the radius before someone is "still". */
  stillAfterMs: number;
}

export const DEFAULT_MOTION: MotionTrackerOptions = { stillRadiusMm: 400, stillAfterMs: 4000 };

export interface MotionTrackerState {
  anchor: Point;
  lastMoveAt: number;
  info: MotionInfo;
}

/**
 * Decides Walking or Still from a stream of positions. Radar jitter stays
 * inside `stillRadiusMm`, so it never flips someone sitting down to Walking.
 */
export function updateMotion(
  state: MotionTrackerState | undefined,
  position: Point,
  now: number,
  options: MotionTrackerOptions = DEFAULT_MOTION,
): MotionTrackerState {
  if (!state) {
    return { anchor: position, lastMoveAt: now, info: { state: "walking", since: now } };
  }
  if (distance(position, state.anchor) > options.stillRadiusMm) {
    const info: MotionInfo =
      state.info.state === "walking" ? state.info : { state: "walking", since: now };
    return { anchor: position, lastMoveAt: now, info };
  }
  if (state.info.state === "walking" && now - state.lastMoveAt >= options.stillAfterMs) {
    return { ...state, info: { state: "still", since: state.lastMoveAt } };
  }
  return state;
}

/* ------------------------------------------------------------------------ */
/* Labels                                                                     */
/* ------------------------------------------------------------------------ */

/** "<1 min", "12 min", "1 h", "2 h 15 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatMotion(motion: MotionInfo, now: number): string {
  if (motion.state === "walking") return "Walking";
  return `Still for ${formatDuration(now - motion.since)}`;
}

/**
 * The status line for a track. A phone alone can only say which room someone
 * is in, not whether they are moving, so phone-only tracks say how long
 * they've been in the room instead of claiming Walking or Still.
 */
export function formatStatus(track: { source: TrackSource; motion: MotionInfo }, now: number): string {
  if (track.source === "phone") return `In room for ${formatDuration(now - track.motion.since)}`;
  return formatMotion(track.motion, now);
}

/**
 * The source line for a track. A held dot (the radar lost someone sitting
 * still; their phone is still in the room) says it is where the radar last
 * saw them.
 */
export function formatTrackSource(track: { source: TrackSource; held?: boolean }): string {
  return track.held ? "Last seen by radar" : formatSource(track.source);
}

export function formatSource(source: TrackSource): string {
  switch (source) {
    case "phone+radar":
      return "Phone + radar";
    case "radar":
      return "Radar only";
    case "phone":
      return "Phone only";
  }
}
