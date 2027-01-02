import {
  isSettled,
  pruneTrail,
  pushTrail,
  smoothDamp,
  type DampState,
  type Point,
  type Snapshot,
  type Track,
  type TrailPoint,
} from "@homeradar/core";
import { useEffect, useRef, useState } from "react";

/** A track as drawn: its smoothed position, trail and fade. */
export interface DisplayTrack extends Track {
  /** Where the dot is drawn right now (the real position is `position`). */
  shown: Point;
  trail: TrailPoint[];
  /** 1 while present, fading to 0 after the track disappears. */
  opacity: number;
}

interface Entry {
  target: Track;
  damp: DampState;
  trail: TrailPoint[];
  removedAt: number | null;
}

const SMOOTH_TIME_MS = 350;
const FADE_OUT_MS = 600;
/**
 * Farther than this between two updates isn't walking: the dot moved to
 * another body (the radar picked someone up again, or a name went to the
 * right person) or to a room's centre. It moves there at once and leaves no
 * trail, so nobody seems to walk through a wall. Same as the bridge's smoothing.
 */
const JUMP_MM = 2500;

/**
 * Turns snapshots (a few per second) into 60 fps motion. With reduced motion
 * the dots jump straight to each new position and no trails are drawn. While
 * paused nothing moves; trails resume fading on resume.
 */
export function useDisplayTracks(
  snapshot: Snapshot | null,
  options: { paused: boolean; reducedMotion: boolean },
): DisplayTrack[] {
  const entries = useRef(new Map<string, Entry>());
  const [frame, setFrame] = useState(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);

  // Take in each new snapshot.
  useEffect(() => {
    if (!snapshot) {
      entries.current.clear();
      setFrame((f) => f + 1);
      return;
    }
    const now = Date.now();
    const seen = new Set<string>();
    for (const track of snapshot.tracks) {
      seen.add(track.id);
      const existing = entries.current.get(track.id);
      if (!existing || existing.target.floorId !== track.floorId) {
        entries.current.set(track.id, {
          target: track,
          damp: { position: track.position, velocity: { x: 0, y: 0 } },
          trail: [],
          removedAt: null,
        });
      } else {
        const from = existing.target.position;
        if (Math.hypot(track.position.x - from.x, track.position.y - from.y) > JUMP_MM) {
          existing.damp = { position: track.position, velocity: { x: 0, y: 0 } };
          existing.trail = [];
        }
        existing.target = track;
        existing.removedAt = null;
      }
    }
    for (const [id, entry] of entries.current) {
      if (!seen.has(id) && entry.removedAt === null) entry.removedAt = now;
    }
    if (optionsRef.current.reducedMotion) {
      for (const entry of entries.current.values()) {
        entry.damp = { position: entry.target.position, velocity: { x: 0, y: 0 } };
        entry.trail = [];
      }
    }
    startLoop();
    setFrame((f) => f + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot]);

  const startLoop = () => {
    if (rafRef.current !== null || optionsRef.current.paused) return;
    lastFrameRef.current = null;
    rafRef.current = requestAnimationFrame(tick);
  };

  const tick = () => {
    rafRef.current = null;
    const { paused, reducedMotion } = optionsRef.current;
    if (paused) return;
    const now = Date.now();
    const dt = lastFrameRef.current === null ? 16 : Math.min(now - lastFrameRef.current, 100);
    lastFrameRef.current = now;
    let busy = false;
    for (const [id, entry] of entries.current) {
      if (entry.removedAt !== null && now - entry.removedAt > FADE_OUT_MS) {
        entries.current.delete(id);
        continue;
      }
      if (reducedMotion) {
        entry.damp = { position: entry.target.position, velocity: { x: 0, y: 0 } };
        entry.trail = [];
      } else {
        entry.damp = smoothDamp(entry.damp, entry.target.position, dt, SMOOTH_TIME_MS);
        entry.trail =
          entry.removedAt === null ? pushTrail(entry.trail, entry.damp.position, now) : pruneTrail(entry.trail, now);
      }
      if (
        entry.removedAt !== null ||
        entry.trail.length > 1 ||
        !isSettled(entry.damp, entry.target.position)
      ) {
        busy = true;
      }
    }
    setFrame((f) => f + 1);
    if (busy) rafRef.current = requestAnimationFrame(tick);
  };

  // Pause stops the loop; resume restarts it.
  useEffect(() => {
    if (options.paused) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    } else {
      startLoop();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.paused, options.reducedMotion]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  void frame;
  const now = Date.now();
  return [...entries.current.values()].map((entry) => ({
    ...entry.target,
    shown: entry.damp.position,
    trail: entry.trail,
    opacity: entry.removedAt === null ? 1 : Math.max(0, 1 - (now - entry.removedAt) / FADE_OUT_MS),
  }));
}
