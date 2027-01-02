import type { PaidTier, PlanReport } from "@homeradar/core";

/** One way to pay for a plan, as the App Store or Google Play sells it. */
export interface PlanOffer {
  /** RevenueCat's package id, to buy it with. */
  id: string;
  tier: PaidTier;
  /** e.g. "$2.99" */
  price: string;
  /** e.g. "month", "year", "3 months"; null when the store doesn't say. */
  period: string | null;
  /** e.g. "1 week free", "$0.99 for the first month"; null without an introductory offer. */
  intro: string | null;
}

export type BuyResult = { ok: true; report: PlanReport } | { ok: false; cancelled: boolean; message: string };

/**
 * Buying plans (milestone 8) through RevenueCat, on iPhone and Android only.
 * Every call is about one account: the bridge's, from its hello. Nothing
 * here runs until it's needed (see PlanWatcher), so a phone that never opens
 * Plans and whose bridge has no plan never talks to RevenueCat.
 */
export interface AppStore {
  /** False on the web and in builds without RevenueCat keys. */
  readonly available: boolean;
  /** Why not, for the Plans screen. */
  readonly unavailableReason: string | null;
  /** Has this phone bought, restored or looked up a plan for this account before? */
  knows(accountId: string): Promise<boolean>;
  /** What the store has for this account now. */
  lookUp(accountId: string): Promise<PlanReport>;
  offers(accountId: string): Promise<PlanOffer[]>;
  buy(accountId: string, offerId: string): Promise<BuyResult>;
  /** Purchases made with this phone's App Store or Google account, moved to this account. */
  restore(accountId: string): Promise<PlanReport>;
  /** The store's own subscription settings (change plan, cancel). */
  manage(): Promise<void>;
}
