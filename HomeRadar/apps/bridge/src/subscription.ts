import { EventEmitter } from "node:events";
import {
  TIER_NAMES,
  nextChange,
  recordFromReport,
  samePlan,
  subscriptionState,
  type PlanReport,
  type SubscriptionInfo,
  type SubscriptionState,
} from "@homeradar/core";
import type { BridgeStore } from "./store";

/**
 * The household's plan (milestone 8), as this bridge knows it.
 *
 * It hears about the plan from the phone that bought it (or any paired phone
 * that looked it up), and, with remote access on, from the relay, which asks
 * RevenueCat itself. The newest word wins. What the plan means for history
 * (how long it's kept, how far back phones can look) is worked out from it
 * and the time: see subscriptionState in @homeradar/core.
 */

export type PlanSource = "phone" | "relay";

export interface SubscriptionsOptions {
  /** HISTORY_DAYS / history_days: a plan never keeps more than this. Null: no limit. */
  capDays?: number | null;
  log?: (message: string) => void;
  now?: () => number;
}

/** Look again at least this often (a timer can't wait for months). */
const MAX_WAIT_MS = 60 * 60_000;

export class Subscriptions extends EventEmitter<{ change: [SubscriptionInfo] }> {
  private timer: NodeJS.Timeout | null = null;
  private last: string;
  private readonly now: () => number;

  constructor(
    private readonly store: BridgeStore,
    private readonly options: SubscriptionsOptions = {},
  ) {
    super();
    this.now = options.now ?? Date.now;
    this.last = JSON.stringify(this.info());
  }

  get capDays(): number | null {
    return this.options.capDays ?? null;
  }

  state(): SubscriptionState {
    return subscriptionState(this.store.plan, this.now(), this.capDays);
  }

  info(): SubscriptionInfo {
    return { accountId: this.store.accountId, ...this.state() };
  }

  /** Watches the clock for the plan ending, or its older history being due for deletion. */
  start(): void {
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** A phone or the relay says what the store has. Returns true if anything changed. */
  async report(report: PlanReport, source: PlanSource): Promise<boolean> {
    const now = this.now();
    const before = this.store.plan;
    let record = recordFromReport(report, now);
    if (!record && before) {
      // The store has no plan at all for this account any more (refunded, or
      // moved to another bridge with Restore purchases). Treat it as ending
      // now, so older history still gets its 7 days before it's trimmed.
      const end = before.expiresAt === null ? now : Math.min(before.expiresAt, now);
      record = { tier: before.tier, expiresAt: end, renews: false, checkedAt: now };
    }
    if (samePlan(before, record)) {
      // Same plan: just remember it was confirmed (without wearing the SD card on every phone connection).
      if (record && before && record.checkedAt - before.checkedAt > 6 * 60 * 60_000) await this.store.setPlan(record);
      return false;
    }
    await this.store.setPlan(record);
    const state = this.state();
    const name = state.plan ? TIER_NAMES[state.plan] : "Free";
    this.options.log?.(
      `Plan: ${state.status === "active" ? `${name}` : state.status === "ended" ? `${name} ended` : "Free"} (from ${source === "relay" ? "the relay" : "a phone"})`,
    );
    return this.check();
  }

  /** Tells listeners if what the plan means has changed since last time. */
  check(): boolean {
    const info = this.info();
    const json = JSON.stringify(info);
    this.schedule();
    if (json === this.last) return false;
    this.last = json;
    this.emit("change", info);
    return true;
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    const at = nextChange(this.state());
    const wait = at === null ? MAX_WAIT_MS : Math.min(MAX_WAIT_MS, Math.max(1_000, at - this.now() + 1_000));
    this.timer = setTimeout(() => this.check(), wait);
    this.timer.unref();
  }
}
