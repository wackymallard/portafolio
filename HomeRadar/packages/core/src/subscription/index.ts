import { sha256 } from "@noble/hashes/sha2.js";
import { toBase64Url, utf8Encode } from "../secure/encoding";

/**
 * Plans (milestone 8).
 *
 *   Free  the live map, and activity history for the last 24 hours
 *   Plus  30 days of history, and remote access through the relay
 *   Pro   90 days of history, and remote access through the relay
 *
 * Prices, billing periods and free trials are set in App Store Connect and
 * Google Play Console, not here.
 *
 * A plan belongs to a bridge, not to a person: whoever pays, everyone paired
 * with that bridge gets it. Each bridge has a random account ID, the "App
 * User ID" RevenueCat files its purchases under. The phone that buys tells the
 * bridge; with remote access on, the relay also checks with RevenueCat.
 *
 * When a plan ends, the bridge keeps the older history for 7 days (phones see
 * only the last 24 hours meanwhile), then deletes it. If the plan was due to
 * renew and nobody has confirmed whether it did, the bridge waits 30 days
 * before deleting anything, so a phone that hasn't opened HomeRadar in a
 * while can't cost you your history.
 */

export type Tier = "free" | "plus" | "pro";
export type PaidTier = Exclude<Tier, "free">;

export const PAID_TIERS: readonly PaidTier[] = ["plus", "pro"];

export interface TierFeatures {
  /** Live map, every floor. */
  liveMap: boolean;
  /** Reach the bridge from outside the home network, through the relay. */
  remoteAccess: boolean;
  /** Days of activity history kept on the bridge; 1 = the last 24 hours. */
  historyDays: number;
}

export const TIERS: Record<Tier, TierFeatures> = {
  free: { liveMap: true, remoteAccess: false, historyDays: 1 },
  plus: { liveMap: true, remoteAccess: true, historyDays: 30 },
  pro: { liveMap: true, remoteAccess: true, historyDays: 90 },
};

export const TIER_NAMES: Record<Tier, string> = { free: "Free", plus: "Plus", pro: "Pro" };

type KeysOfType<T, V> = { [K in keyof T]: T[K] extends V ? K : never }[keyof T];

export type BooleanFeature = KeysOfType<TierFeatures, boolean>;
export type LimitFeature = KeysOfType<TierFeatures, number>;

export function can(tier: Tier, feature: BooleanFeature): boolean {
  return TIERS[tier][feature];
}

export function limit(tier: Tier, feature: LimitFeature): number {
  return TIERS[tier][feature];
}

export const isTier = (value: unknown): value is Tier => value === "free" || value === "plus" || value === "pro";
export const isPaidTier = (value: unknown): value is PaidTier => value === "plus" || value === "pro";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days the bridge keeps older history after a plan ends, before deleting it. */
export const PLAN_GRACE_DAYS = 7;
/** Days the bridge waits for word of a renewal that was due, before treating the plan as ended. */
export const RENEWAL_WAIT_DAYS = 30;

// --- the bridge's account ----------------------------------------------------

const ACCOUNT_ID = /^hr_[A-Za-z0-9_-]{22}$/;

/**
 * The account ID that goes with a bridge's secret (the token it also uses to
 * claim its room on the relay). One-way: knowing the ID tells nothing about
 * the secret, and the relay works it out from the token, so a bridge can't
 * borrow another bridge's plan.
 */
export function accountIdFor(bridgeSecret: string): string {
  return `hr_${toBase64Url(sha256(utf8Encode(`homeradar/account|${bridgeSecret}`))).slice(0, 22)}`;
}

export function isAccountId(value: unknown): value is string {
  return typeof value === "string" && ACCOUNT_ID.test(value);
}

// --- what the bridge remembers, and what that means now ----------------------

/** A paid plan, as a phone or the relay last described it. */
export interface PlanRecord {
  tier: PaidTier;
  /** When the paid period ends (epoch ms); null for a plan without an end. */
  expiresAt: number | null;
  /** The store was going to renew it at expiresAt, as far as we last heard. */
  renews: boolean;
  /** When a phone or the relay last told the bridge. */
  checkedAt: number;
}

/** What a phone (from the store) or the relay (from RevenueCat) reports. Free: no paid plan, ever. */
export interface PlanReport {
  tier: Tier;
  expiresAt: number | null;
  renews: boolean;
}

export type PlanStatus = "free" | "active" | "ended";

export interface SubscriptionState {
  /** free: no plan (or an ended plan whose history was trimmed); ended: within the wait after it ended. */
  status: PlanStatus;
  /** Whose features apply now: the paid tier while active, free otherwise. */
  tier: Tier;
  /** The paid plan, active or recently ended; null on free. */
  plan: PaidTier | null;
  expiresAt: number | null;
  renews: boolean;
  /** Days of history the bridge keeps now. */
  keepDays: number;
  /** Days of history phones can see now (the last 24 hours, unless a plan is active). */
  shownDays: number;
  /** When an ended plan's older history will be deleted; null otherwise. */
  deleteAt: number | null;
}

/** What phones are told: the state, and the account to buy a plan for. */
export interface SubscriptionInfo extends SubscriptionState {
  accountId: string;
}

export function recordFromReport(report: PlanReport, now: number): PlanRecord | null {
  if (!isPaidTier(report.tier)) return null;
  return { tier: report.tier, expiresAt: report.expiresAt, renews: report.renews, checkedAt: now };
}

/** The same plan, as far as anyone using it can tell (checkedAt aside). */
export function samePlan(a: PlanRecord | null, b: PlanRecord | null): boolean {
  if (!a || !b) return a === b;
  return a.tier === b.tier && a.expiresAt === b.expiresAt && a.renews === b.renews;
}

/**
 * What a plan means at `now`. `capDays` is a limit set on the bridge
 * (HISTORY_DAYS / the add-on's history_days); a plan never keeps more.
 */
export function subscriptionState(record: PlanRecord | null, now: number, capDays: number | null = null): SubscriptionState {
  const cap = (days: number) => Math.max(1, capDays ? Math.min(days, capDays) : days);
  const free: SubscriptionState = { status: "free", tier: "free", plan: null, expiresAt: null, renews: false, keepDays: 1, shownDays: 1, deleteAt: null };
  if (!record) return free;
  const days = cap(TIERS[record.tier].historyDays);
  if (record.expiresAt === null || now < record.expiresAt) {
    return { status: "active", tier: record.tier, plan: record.tier, expiresAt: record.expiresAt, renews: record.renews, keepDays: days, shownDays: days, deleteAt: null };
  }
  const deleteAt = record.expiresAt + (record.renews ? RENEWAL_WAIT_DAYS : PLAN_GRACE_DAYS) * DAY_MS;
  if (now >= deleteAt) return free;
  return { status: "ended", tier: "free", plan: record.tier, expiresAt: record.expiresAt, renews: record.renews, keepDays: days, shownDays: 1, deleteAt };
}

/** The oldest moment phones may see. */
export function shownFrom(state: Pick<SubscriptionState, "shownDays">, now: number): number {
  return now - state.shownDays * DAY_MS;
}

/** When the state can next change on its own (a plan ending, history being trimmed); null if never. */
export function nextChange(state: SubscriptionState): number | null {
  if (state.status === "active") return state.expiresAt;
  if (state.status === "ended") return state.deleteAt;
  return null;
}

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNullableTime = (v: unknown): v is number | null => v === null || (isNumber(v) && v >= 0);

export function parsePlanReport(value: unknown): PlanReport | null {
  if (!isObject(value) || !isTier(value.tier) || !isNullableTime(value.expiresAt) || typeof value.renews !== "boolean") return null;
  if (value.tier === "free") return { tier: "free", expiresAt: null, renews: false };
  return { tier: value.tier, expiresAt: value.expiresAt, renews: value.renews };
}

export function parsePlanRecord(value: unknown): PlanRecord | null {
  if (!isObject(value) || !isPaidTier(value.tier) || !isNullableTime(value.expiresAt) || typeof value.renews !== "boolean" || !isNumber(value.checkedAt)) return null;
  return { tier: value.tier, expiresAt: value.expiresAt, renews: value.renews, checkedAt: value.checkedAt };
}

const STATUSES = new Set<PlanStatus>(["free", "active", "ended"]);
const isDays = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 3650;

export function parseSubscriptionInfo(value: unknown): SubscriptionInfo | null {
  if (!isObject(value) || !isAccountId(value.accountId) || !STATUSES.has(value.status as PlanStatus) || !isTier(value.tier)) return null;
  if (!(value.plan === null || isPaidTier(value.plan)) || !isNullableTime(value.expiresAt) || typeof value.renews !== "boolean") return null;
  if (!isDays(value.keepDays) || !isDays(value.shownDays) || !isNullableTime(value.deleteAt)) return null;
  return {
    accountId: value.accountId,
    status: value.status as PlanStatus,
    tier: value.tier,
    plan: value.plan as PaidTier | null,
    expiresAt: value.expiresAt,
    renews: value.renews,
    keepDays: value.keepDays,
    shownDays: value.shownDays,
    deleteAt: value.deleteAt,
  };
}

// --- RevenueCat ----------------------------------------------------------------

/**
 * One entitlement, as either side sees it: the app from the SDK's
 * CustomerInfo, the relay from RevenueCat's REST API. Entitlement IDs are
 * "plus" and "pro" (set up in RevenueCat; README → Subscriptions).
 */
export interface EntitlementSnapshot {
  id: string;
  active: boolean;
  /** End of the paid period, epoch ms; null for one that doesn't end. */
  expiresAt: number | null;
  renews: boolean;
}

/**
 * The plan a list of entitlements adds up to: Pro over Plus, active over
 * ended. An entitlement the store still counts as paid after its end date (a
 * billing retry) is treated as paid for another day, then looked at again.
 */
export function reportFromEntitlements(list: Iterable<EntitlementSnapshot>, now: number): PlanReport {
  const known = [...list].filter((e) => isPaidTier(e.id));
  const rank = (e: EntitlementSnapshot) => (e.id === "pro" ? 1 : 0);
  const active = known.filter((e) => e.active).sort((a, b) => rank(b) - rank(a))[0];
  if (active) {
    let expiresAt = active.expiresAt;
    if (expiresAt !== null && expiresAt < now + 60 * 60_000) expiresAt = now + DAY_MS;
    return { tier: active.id as PaidTier, expiresAt, renews: active.renews };
  }
  // Ended ones: the one that ended last says when the plan ended.
  const ended = known.filter((e) => e.expiresAt !== null).sort((a, b) => b.expiresAt! - a.expiresAt! || rank(b) - rank(a))[0];
  if (ended) return { tier: ended.id as PaidTier, expiresAt: ended.expiresAt, renews: ended.renews };
  return { tier: "free", expiresAt: null, renews: false };
}

const time = (v: unknown): number | null => {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
};

/**
 * Entitlements from RevenueCat's REST API (GET /v1/subscribers/{app_user_id}).
 * Returns null if the answer doesn't look like one.
 */
export function entitlementsFromSubscriber(body: unknown, now: number): EntitlementSnapshot[] | null {
  if (!isObject(body) || !isObject(body.subscriber)) return null;
  const subscriber = body.subscriber;
  const entitlements = isObject(subscriber.entitlements) ? subscriber.entitlements : {};
  const subscriptions = isObject(subscriber.subscriptions) ? subscriber.subscriptions : {};
  const out: EntitlementSnapshot[] = [];
  for (const [id, raw] of Object.entries(entitlements)) {
    if (!isObject(raw)) continue;
    const expires = time(raw.expires_date);
    const grace = time(raw.grace_period_expires_date);
    const lifetime = raw.expires_date === null;
    const end = lifetime ? null : Math.max(expires ?? 0, grace ?? 0) || null;
    if (!lifetime && end === null) continue;
    const product = typeof raw.product_identifier === "string" ? subscriptions[raw.product_identifier] : undefined;
    const renews = !lifetime && isObject(product) && product.unsubscribe_detected_at == null && product.refunded_at == null;
    out.push({ id, active: lifetime || (end !== null && end > now), expiresAt: end, renews });
  }
  return out;
}
