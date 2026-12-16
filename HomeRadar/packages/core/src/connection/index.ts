import type { Snapshot } from "../plan/presence";
import type { HomeConfig } from "../plan/types";
import { createSimulator, type Simulator } from "../simulator/index";

/**
 * How an app gets live data. The UI only talks to this interface, so the
 * source can change without touching any screen:
 *
 * - DemoConnection        runs the simulator inside the app (milestone 1)
 * - LocalBridgeConnection WebSocket to the bridge on the home network (milestone 2)
 * - RelayConnection       the same protocol through a relay, for remote access (paid, later)
 */

export type ConnectionKind = "demo" | "local" | "relay";

export type ConnectionStatus = "idle" | "connecting" | "live" | "error";

export type ConnectionEvent =
  | { type: "config"; config: HomeConfig }
  | { type: "snapshot"; snapshot: Snapshot }
  | { type: "status"; status: ConnectionStatus; error?: string };

export type ConnectionListener = (event: ConnectionEvent) => void;

export interface HomeConnection {
  readonly kind: ConnectionKind;
  readonly status: ConnectionStatus;
  connect(): Promise<void>;
  disconnect(): void;
  /** Returns an unsubscribe function. */
  subscribe(listener: ConnectionListener): () => void;
}

/** Timer functions, injectable so tests can drive time by hand. */
export interface Scheduler {
  now(): number;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

type TimerGlobals = {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
};

export const systemScheduler: Scheduler = {
  now: () => Date.now(),
  setInterval: (callback, ms) => (globalThis as unknown as TimerGlobals).setInterval(callback, ms),
  clearInterval: (handle) => (globalThis as unknown as TimerGlobals).clearInterval(handle),
};

/** Shared listener bookkeeping for connection implementations. */
export abstract class BaseConnection implements HomeConnection {
  abstract readonly kind: ConnectionKind;
  private listeners = new Set<ConnectionListener>();
  private currentStatus: ConnectionStatus = "idle";

  get status(): ConnectionStatus {
    return this.currentStatus;
  }

  abstract connect(): Promise<void>;
  abstract disconnect(): void;

  subscribe(listener: ConnectionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  protected emit(event: ConnectionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }

  protected setStatus(status: ConnectionStatus, error?: string): void {
    this.currentStatus = status;
    this.emit(error === undefined ? { type: "status", status } : { type: "status", status, error });
  }
}

export interface DemoConnectionOptions {
  config: HomeConfig;
  seed?: number;
  /** How often to emit a snapshot. Default 250 ms. */
  intervalMs?: number;
  scheduler?: Scheduler;
}

/** Simulated data, entirely on the device. No network. */
export class DemoConnection extends BaseConnection {
  readonly kind = "demo" as const;
  private simulator: Simulator | null = null;
  private timer: unknown = null;
  private lastTick = 0;
  private readonly scheduler: Scheduler;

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
    this.lastTick = now;
    this.emit({ type: "config", config: this.options.config });
    this.setStatus("live");
    this.emit({ type: "snapshot", snapshot: this.simulator.snapshot() });
    this.timer = this.scheduler.setInterval(() => this.tick(), this.options.intervalMs ?? 250);
  }

  disconnect(): void {
    if (this.timer !== null) this.scheduler.clearInterval(this.timer);
    this.timer = null;
    this.simulator = null;
    this.setStatus("idle");
  }

  private tick(): void {
    if (!this.simulator) return;
    const now = this.scheduler.now();
    // After the app was in the background, don't fast-forward minutes at once.
    const dt = Math.min(now - this.lastTick, 5_000);
    this.lastTick = now;
    this.emit({ type: "snapshot", snapshot: this.simulator.step(dt) });
  }
}
