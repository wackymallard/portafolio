import type { RelayInfo } from "../secure/pairing";
import type { Visit } from "../history/index";
import type { Snapshot } from "../plan/presence";
import type { HomeConfig } from "../plan/types";
import type { PlanBridgeMessage } from "../protocol/index";
import type { BridgeState } from "./local";
import type { PlanReport } from "../subscription/index";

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
  | { type: "status"; status: ConnectionStatus; error?: string; code?: string }
  | { type: "bridge"; bridge: BridgeState }
  /** A shared-plan message from the bridge, for PlanSync. */
  | { type: "plan"; message: PlanBridgeMessage }
  /** Someone deleted the activity history: anything showing it is out of date. */
  | { type: "history_cleared" }
  /**
   * The bridge's remote access changed (turned on, off, or a new relay):
   * save it with the pairing so the app can reach the bridge away from home.
   */
  | { type: "relay"; relay: RelayInfo | null };

/**
 * An answer to `history()`.
 * - offline: not connected right now
 * - unsupported: the bridge is older than milestone 5 and keeps no history
 * - timeout: the bridge didn't answer in time
 * - failed: the bridge refused (the message says why)
 */
export type HistoryAnswer =
  /** keepDays: how many days back this phone may look; shownFrom (milestone 8 bridges): nothing older is sent. */
  | { ok: true; visits: Visit[]; keepDays: number; now: number; truncated: boolean; shownFrom?: number }
  | { ok: false; reason: "offline" | "unsupported" | "timeout" | "failed"; message?: string };

export type ConnectionListener = (event: ConnectionEvent) => void;

export interface HomeConnection {
  readonly kind: ConnectionKind;
  readonly status: ConnectionStatus;
  connect(): Promise<void>;
  disconnect(): void;
  /** Returns an unsubscribe function. */
  subscribe(listener: ConnectionListener): () => void;
  /** Room visits that overlap [from, to), epoch ms. Missing where there's no history. */
  history?(from: number, to: number): Promise<HistoryAnswer>;
  /** Deletes all activity history. False if it couldn't be sent. */
  clearHistory?(): boolean;
  /** Tells the bridge what the app store has for its account (milestone 8). False if it couldn't be sent. */
  reportSubscription?(report: { accountId: string } & PlanReport): boolean;
}

/** Timer functions, injectable so tests can drive time by hand. */
export interface Scheduler {
  now(): number;
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

type TimerGlobals = {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

const timers = () => globalThis as unknown as TimerGlobals;

export const systemScheduler: Scheduler = {
  now: () => Date.now(),
  setInterval: (callback, ms) => timers().setInterval(callback, ms),
  clearInterval: (handle) => timers().clearInterval(handle),
  setTimeout: (callback, ms) => timers().setTimeout(callback, ms),
  clearTimeout: (handle) => timers().clearTimeout(handle),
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

  protected setStatus(status: ConnectionStatus, error?: string, code?: string): void {
    this.currentStatus = status;
    this.emit({
      type: "status",
      status,
      ...(error !== undefined ? { error } : {}),
      ...(code !== undefined ? { code } : {}),
    });
  }
}
