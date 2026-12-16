/**
 * Feature flags by subscription tier. The UI only asks `can()` or `limit()`;
 * where the tier comes from (a stub today, RevenueCat later) is hidden behind
 * EntitlementSource.
 *
 * The numbers are a draft for you to decide on, not a product decision.
 */

export type Tier = "free" | "plus" | "family";

export interface TierFeatures {
  /** Live map, every floor. */
  liveMap: boolean;
  /** Reach the bridge from outside the home network, through the relay. */
  remoteAccess: boolean;
  /** Days of activity history kept on the bridge; 1 = the last 24 hours. */
  historyDays: number;
  /** Phones and tablets that can be paired with the bridge. */
  pairedDevices: number;
}

export const TIERS: Record<Tier, TierFeatures> = {
  free: { liveMap: true, remoteAccess: false, historyDays: 1, pairedDevices: 2 },
  plus: { liveMap: true, remoteAccess: true, historyDays: 30, pairedDevices: 5 },
  family: { liveMap: true, remoteAccess: true, historyDays: 90, pairedDevices: 10 },
};

type KeysOfType<T, V> = { [K in keyof T]: T[K] extends V ? K : never }[keyof T];

export type BooleanFeature = KeysOfType<TierFeatures, boolean>;
export type LimitFeature = KeysOfType<TierFeatures, number>;

export function can(tier: Tier, feature: BooleanFeature): boolean {
  return TIERS[tier][feature];
}

export function limit(tier: Tier, feature: LimitFeature): number {
  return TIERS[tier][feature];
}

export interface EntitlementSource {
  getTier(): Promise<Tier>;
  /** Called when the tier changes, e.g. after a purchase. Returns an unsubscribe function. */
  subscribe(listener: (tier: Tier) => void): () => void;
}

/** Until in-app purchases exist, everyone is on the free tier. */
export function staticEntitlements(tier: Tier = "free"): EntitlementSource {
  return {
    getTier: async () => tier,
    subscribe: () => () => {},
  };
}
