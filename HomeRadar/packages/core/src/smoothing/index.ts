import { distance, lerpPoint, type Point } from "../geometry/index";

/**
 * Takes the jitter out of radar positions before they reach the map.
 *
 * Two steps: a deadband (moves smaller than `deadbandMm` are ignored, so
 * someone sitting down doesn't wobble), then an exponential moving average
 * whose weight comes from the time since the last reading, so it behaves the
 * same whether readings arrive five times a second or once a second.
 * Big jumps (a body re-found across the room) are taken at once.
 */

export interface SmoothingOptions {
  /** Moves smaller than this are treated as noise. */
  deadbandMm: number;
  /** How quickly the smoothed position catches up: about 63% of the way in this time. */
  timeConstantMs: number;
  /** Jumps at least this big are taken straight away instead of glided. */
  jumpMm: number;
}

export const DEFAULT_SMOOTHING: SmoothingOptions = { deadbandMm: 150, timeConstantMs: 300, jumpMm: 2500 };

export interface SmoothState {
  position: Point;
  /** Epoch ms of the last reading. */
  t: number;
}

export function smoothPosition(
  state: SmoothState | undefined,
  raw: Point,
  t: number,
  options: SmoothingOptions = DEFAULT_SMOOTHING,
): SmoothState {
  if (!state) return { position: raw, t };
  const dt = Math.max(0, t - state.t);
  const d = distance(raw, state.position);
  if (d >= options.jumpMm) return { position: raw, t };
  if (d <= options.deadbandMm) return { position: state.position, t };
  const alpha = 1 - Math.exp(-dt / Math.max(1, options.timeConstantMs));
  return { position: lerpPoint(state.position, raw, alpha), t };
}
