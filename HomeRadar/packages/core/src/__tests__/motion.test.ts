import { describe, expect, it } from "vitest";
import {
  DEFAULT_MOTION,
  formatMotion,
  formatSource,
  formatStatus,
  formatTrackSource,
  isSettled,
  pushTrail,
  smoothDamp,
  trailOpacity,
  updateMotion,
  type DampState,
  type MotionTrackerState,
} from "../motion";

describe("smoothDamp", () => {
  it("glides to a fixed target without overshooting", () => {
    let state: DampState = { position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } };
    const target = { x: 1000, y: 0 };
    let maxX = 0;
    for (let i = 0; i < 120; i++) {
      state = smoothDamp(state, target, 16, 300);
      maxX = Math.max(maxX, state.position.x);
    }
    expect(maxX).toBeLessThanOrEqual(1000);
    expect(isSettled(state, target)).toBe(true);
  });

  it("moves part of the way in one frame", () => {
    const next = smoothDamp({ position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 } }, { x: 0, y: 1000 }, 16, 300);
    expect(next.position.y).toBeGreaterThan(0);
    expect(next.position.y).toBeLessThan(100);
  });

  it("ignores a zero time step", () => {
    const state: DampState = { position: { x: 5, y: 5 }, velocity: { x: 1, y: 0 } };
    expect(smoothDamp(state, { x: 100, y: 100 }, 0, 300)).toBe(state);
  });
});

describe("trails", () => {
  it("skips tiny steps and keeps real ones", () => {
    let trail = pushTrail([], { x: 0, y: 0 }, 0);
    trail = pushTrail(trail, { x: 10, y: 0 }, 100);
    trail = pushTrail(trail, { x: 100, y: 0 }, 200);
    expect(trail.map((p) => p.x)).toEqual([0, 100]);
  });

  it("drops points older than the trail duration and fades the rest", () => {
    let trail = pushTrail([], { x: 0, y: 0 }, 0);
    trail = pushTrail(trail, { x: 500, y: 0 }, 3000);
    expect(trailOpacity(trail[0]!, 2500)).toBeCloseTo(0.5);
    trail = pushTrail(trail, { x: 1000, y: 0 }, 6000);
    expect(trail.map((p) => p.x)).toEqual([500, 1000]);
  });

  it("caps the number of points", () => {
    let trail = pushTrail([], { x: 0, y: 0 }, 0, { durationMs: 100_000, minStepMm: 1, maxPoints: 3 });
    for (let i = 1; i <= 5; i++) {
      trail = pushTrail(trail, { x: i * 100, y: 0 }, i, { durationMs: 100_000, minStepMm: 1, maxPoints: 3 });
    }
    expect(trail.map((p) => p.x)).toEqual([300, 400, 500]);
  });
});

describe("walking or still", () => {
  it("becomes still after a few seconds in one place, despite jitter", () => {
    let state: MotionTrackerState | undefined;
    state = updateMotion(state, { x: 0, y: 0 }, 0);
    expect(state.info.state).toBe("walking");
    for (let t = 500; t <= 6000; t += 500) {
      const jitter = t % 1000 === 0 ? 120 : -120;
      state = updateMotion(state, { x: jitter, y: jitter / 2 }, t);
    }
    expect(state.info).toEqual({ state: "still", since: 0 });
  });

  it("starts walking again when someone leaves the spot", () => {
    let state = updateMotion(undefined, { x: 0, y: 0 }, 0);
    state = updateMotion(state, { x: 0, y: 0 }, DEFAULT_MOTION.stillAfterMs + 1);
    expect(state.info.state).toBe("still");
    state = updateMotion(state, { x: 900, y: 0 }, 60_000);
    expect(state.info).toEqual({ state: "walking", since: 60_000 });
  });

  it("formats the status line", () => {
    expect(formatMotion({ state: "walking", since: 0 }, 99_999)).toBe("Walking");
    expect(formatMotion({ state: "still", since: 0 }, 30_000)).toBe("Still for <1 min");
    expect(formatMotion({ state: "still", since: 0 }, 7 * 60_000 + 5)).toBe("Still for 7 min");
    expect(formatMotion({ state: "still", since: 0 }, 60 * 60_000)).toBe("Still for 1 h");
    expect(formatMotion({ state: "still", since: 0 }, 135 * 60_000)).toBe("Still for 2 h 15 min");
  });

  it("labels each source", () => {
    expect(formatSource("phone+radar")).toBe("Phone + radar");
    expect(formatSource("radar")).toBe("Radar only");
    expect(formatSource("phone")).toBe("Phone only");
    expect(formatTrackSource({ source: "phone+radar" })).toBe("Phone + radar");
    // The radar lost them sitting still: their dot is where it last saw them.
    expect(formatTrackSource({ source: "phone+radar", held: true })).toBe("Last seen by radar");
    expect(formatStatus({ source: "phone+radar", motion: { state: "still", since: 0 } }, 12 * 60_000)).toBe("Still for 12 min");
  });
});
