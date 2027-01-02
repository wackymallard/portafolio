import { FusionEngine } from "../fusion/index";
import { VisitRecorder, demoHistory, placesFromTracks, type Visit } from "../history/index";
import type { Snapshot } from "../plan/presence";
import type { HomeConfig } from "../plan/types";
import { createSimulator, type Simulator } from "../simulator/index";
import { BaseConnection, systemScheduler, type HistoryAnswer, type Scheduler } from "./base";

/** Days of made-up history the demo starts with. */
const DEMO_HISTORY_DAYS = 30;

export interface DemoConnectionOptions {
  config: HomeConfig;
  seed?: number;
  /** How often to emit a snapshot. Default 250 ms. */
  intervalMs?: number;
  scheduler?: Scheduler;
}

/**
 * Simulated data, entirely on the device. No network. The simulator plays the
 * sensors (Bermuda rooms and noisy radar readings) and the same fusion as the
 * bridge turns them into dots, so the demo behaves like a real house. Its
 * activity history is made up for past days and recorded live from then on,
 * in memory only.
 */
export class DemoConnection extends BaseConnection {
  readonly kind = "demo" as const;
  private simulator: Simulator | null = null;
  private fusion: FusionEngine | null = null;
  private timer: unknown = null;
  private lastTick = 0;
  private readonly scheduler: Scheduler;
  private recorder = new VisitRecorder();
  private visits: Visit[] = [];

  constructor(private readonly options: DemoConnectionOptions) {
    super();
    this.scheduler = options.scheduler ?? systemScheduler;
  }

  async connect(): Promise<void> {
    if (this.timer !== null) return;
    this.setStatus("connecting");
    const now = this.scheduler.now();
    this.simulator = createSimulator({
      config: this.options.config,
      seed: this.options.seed ?? 7,
      startTime: now,
    });
    this.fusion = new FusionEngine();
    this.fusion.setFloors(this.options.config.floors);
    this.recorder = new VisitRecorder();
    this.visits = demoHistory(this.options.config, { now, days: DEMO_HISTORY_DAYS, seed: this.options.seed ?? 7 });
    this.lastTick = now;
    this.emit({ type: "config", config: this.options.config });
    this.setStatus("live");
    this.emit({ type: "snapshot", snapshot: this.fused() });
    this.timer = this.scheduler.setInterval(() => this.tick(), this.options.intervalMs ?? 250);
  }

  disconnect(): void {
    if (this.timer !== null) this.scheduler.clearInterval(this.timer);
    this.timer = null;
    this.simulator = null;
    this.fusion = null;
    this.setStatus("idle");
  }

  private tick(): void {
    if (!this.simulator) return;
    const now = this.scheduler.now();
    // After the app was in the background, don't fast-forward minutes at once.
    const dt = Math.min(now - this.lastTick, 5_000);
    this.lastTick = now;
    this.simulator.advance(dt);
    const snapshot = this.fused();
    const { floors, people } = this.options.config;
    this.visits.push(...this.recorder.observe(now, placesFromTracks(floors, people, snapshot.tracks)));
    this.emit({ type: "snapshot", snapshot });
  }

  async history(from: number, to: number): Promise<HistoryAnswer> {
    if (!this.simulator) return { ok: false, reason: "offline" };
    const now = this.scheduler.now();
    const visits = [...this.visits, ...this.recorder.ongoing()].filter((v) => v.start < to && (v.end ?? now) > from);
    return { ok: true, visits, keepDays: DEMO_HISTORY_DAYS, now, truncated: false };
  }

  clearHistory(): boolean {
    this.visits = [];
    this.recorder.clear();
    this.emit({ type: "history_cleared" });
    return true;
  }

  private fused(): Snapshot {
    return this.fusion!.step(this.simulator!.raw());
  }
}

