import {
  accountIdFor,
  entitlementsFromSubscriber,
  isAccountId,
  isPaidTier,
  reportFromEntitlements,
  type PlanReport,
} from "@homeradar/core/subscription";

/**
 * Plan checks on the shared relay (milestone 8), shared by the Cloudflare
 * Durable Object (worker.ts) and the Node version (node.ts).
 *
 * Remote access comes with Plus and Pro. When a bridge connects, the relay
 * works out the bridge's account ID from its token (the same way the bridge
 * does: accountIdFor in @homeradar/core) and asks RevenueCat whether that
 * account has an active "plus" or "pro" entitlement. No plan: the bridge is
 * turned away with HTTP 402, and phones asking for it get close code 4402. A
 * plan: the bridge is let in and told what RevenueCat said, and the relay
 * looks again every few hours and when the plan is due to end.
 *
 * Only the relay knows the RevenueCat secret key (a Cloudflare secret, never
 * in the repository or the app). A relay without one (your own) checks
 * nothing and lets every bridge with the right token in, as before.
 *
 * What the relay keeps per room: the bridge token's hash (from milestone 6),
 * the account ID, and the last answer (plan, end date, whether it renews,
 * when it was checked). No names, emails or receipts: RevenueCat has those
 * it needs from the app stores, filed under the account ID.
 */

/** Phones (and a connected bridge whose plan just ended) are closed with this. */
export const PLAN_REQUIRED = 4402;
/** Look again this often while a bridge is connected. */
export const PLAN_CHECK_MS = 6 * 60 * 60_000;
/** If RevenueCat can't be reached, a plan checked within this long still counts. */
const STALE_OK_MS = 3 * 24 * 60 * 60_000;

export const REVENUECAT_API_URL = "https://api.revenuecat.com";

/** The last answer for a room, kept in the room's storage. */
export interface RoomPlan extends PlanReport {
  accountId: string;
  checkedAt: number;
}

export interface PlanStorage {
  get(): Promise<RoomPlan | null>;
  put(plan: RoomPlan): Promise<void>;
}

export interface PlanCheckOptions {
  /** RevenueCat secret API key; null or empty: this relay doesn't check plans. */
  secret: string | null | undefined;
  /** Default https://api.revenuecat.com (tests point it at a fake). */
  apiUrl?: string | null;
  fetch?: typeof fetch;
  now?: () => number;
  /**
   * A stored answer without a plan is trusted this long, then RevenueCat is
   * asked again (someone may have just bought one). Default 1 min, so a
   * bridge knocking again and again can't make the relay hammer RevenueCat.
   */
  recheckFreeMs?: number;
}

export type Admission =
  /** plan: what to tell the bridge; null when this relay doesn't check plans. */
  | { ok: true; plan: RoomPlan | null }
  | { ok: false; status: 402 | 503; message: string };

export function checksPlans(options: PlanCheckOptions): boolean {
  return Boolean(options.secret);
}

export function isActive(plan: PlanReport, now: number): boolean {
  return isPaidTier(plan.tier) && (plan.expiresAt === null || plan.expiresAt > now);
}

/** When to look again: every few hours, and just after the plan is due to end. */
export function nextCheckAt(plan: RoomPlan): number {
  const regular = plan.checkedAt + PLAN_CHECK_MS;
  return plan.expiresAt !== null && plan.expiresAt > plan.checkedAt ? Math.min(regular, plan.expiresAt + 60_000) : regular;
}

/** What to tell the bridge: just the plan, not the account (the bridge knows its own). */
export function planMessage(plan: RoomPlan): string {
  return JSON.stringify({ t: "plan", d: { tier: plan.tier, expiresAt: plan.expiresAt, renews: plan.renews } });
}

export function parseRoomPlan(value: unknown): RoomPlan | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (!isAccountId(v.accountId) || typeof v.checkedAt !== "number" || typeof v.renews !== "boolean") return null;
  if (!(v.tier === "free" || isPaidTier(v.tier)) || !(v.expiresAt === null || typeof v.expiresAt === "number")) return null;
  return { accountId: v.accountId, tier: v.tier, expiresAt: v.expiresAt, renews: v.renews, checkedAt: v.checkedAt };
}

/** Asks RevenueCat about one account. Null if it couldn't be asked or didn't answer sensibly. */
export async function fetchPlan(options: PlanCheckOptions, accountId: string): Promise<RoomPlan | null> {
  const now = (options.now ?? Date.now)();
  const base = (options.apiUrl || REVENUECAT_API_URL).replace(/\/+$/, "");
  try {
    const response = await (options.fetch ?? fetch)(`${base}/v1/subscribers/${encodeURIComponent(accountId)}`, {
      headers: { Authorization: `Bearer ${options.secret}`, Accept: "application/json" },
    });
    if (!response.ok) return null;
    const list = entitlementsFromSubscriber(await response.json(), now);
    if (!list) return null;
    return { accountId, ...reportFromEntitlements(list, now), checkedAt: now };
  } catch {
    return null;
  }
}

/**
 * The plan to go by: the stored answer if it's recent and for this account,
 * otherwise a fresh one (stored). If RevenueCat can't be reached, a recent
 * enough stored answer still counts.
 */
export async function currentPlan(options: PlanCheckOptions, storage: PlanStorage, accountId: string, force = false): Promise<RoomPlan | null> {
  const now = (options.now ?? Date.now)();
  const stored = await storage.get();
  const usable = stored && stored.accountId === accountId ? stored : null;
  const freshUntil = usable && (isActive(usable, now) ? nextCheckAt(usable) : usable.checkedAt + (options.recheckFreeMs ?? 60_000));
  if (!force && usable && freshUntil !== null && now < freshUntil) return usable;
  const fresh = await fetchPlan(options, accountId);
  if (fresh) {
    await storage.put(fresh);
    return fresh;
  }
  return usable && now - usable.checkedAt < STALE_OK_MS ? usable : null;
}

/** A bridge with this token wants in. */
export async function admitBridge(options: PlanCheckOptions, storage: PlanStorage, token: string): Promise<Admission> {
  if (!checksPlans(options)) return { ok: true, plan: null };
  const plan = await currentPlan(options, storage, accountIdFor(token));
  if (!plan) return { ok: false, status: 503, message: "Couldn't check this bridge's plan. Try again later." };
  if (!isActive(plan, (options.now ?? Date.now)())) {
    return { ok: false, status: 402, message: "Remote access through this relay comes with Plus or Pro." };
  }
  return { ok: true, plan };
}

/** Looks again while the bridge is connected: the new plan, and whether it still includes remote access. */
export async function recheckPlan(options: PlanCheckOptions, storage: PlanStorage): Promise<{ plan: RoomPlan; active: boolean } | null> {
  if (!checksPlans(options)) return null;
  const stored = await storage.get();
  if (!stored) return null;
  const plan = await currentPlan(options, storage, stored.accountId, true);
  if (!plan) return null;
  return { plan, active: isActive(plan, (options.now ?? Date.now)()) };
}

/** A phone wants the bridge, which isn't connected: say it's the plan if that's why. */
export async function phoneCloseCode(options: PlanCheckOptions, storage: PlanStorage, offline: number): Promise<number> {
  if (!checksPlans(options)) return offline;
  const stored = await storage.get();
  return stored && !isActive(stored, (options.now ?? Date.now)()) ? PLAN_REQUIRED : offline;
}
