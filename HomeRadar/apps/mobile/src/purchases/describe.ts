import { TIER_NAMES, TIERS, recordFromReport, subscriptionState, type PaidTier, type PlanReport, type SubscriptionInfo } from "@homeradar/core";

/** "Jan 3", or "Jan 3, 2028" when it isn't this year. */
export function dayWords(ms: number, now = Date.now()): string {
  const date = new Date(ms);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

/** "the last 24 hours", "30 days". */
export function historyWords(days: number): string {
  return days <= 1 ? "the last 24 hours" : `${days} days`;
}

/** What a paid plan includes, in a few words. */
export function tierPerks(tier: PaidTier): string {
  return `${TIERS[tier].historyDays} days of activity history, and the map away from home`;
}

/**
 * One line about the bridge's plan for the start screen. The plan may have
 * been remembered from a while ago, so an end date already gone by is said
 * as such rather than as "renews".
 */
export function planLine(info: SubscriptionInfo | null, now = Date.now()): string | null {
  if (!info) return null;
  if (info.status === "free" || !info.plan) return "Plan: Free (activity from the last 24 hours)";
  const name = TIER_NAMES[info.plan];
  if (info.expiresAt === null) return `Plan: ${name}`;
  const day = dayWords(info.expiresAt, now);
  if (info.status === "active" && info.expiresAt > now) return `Plan: ${name}, ${info.renews ? "renews" : "ends"} ${day}`;
  if (info.renews) return `Plan: ${name}, renewal due ${day} (open the map to check)`;
  return `Plan: ${name} ended ${day}`;
}

/** Would the bridge see a different plan if this phone passed on what the store said? */
export function differs(report: PlanReport, info: SubscriptionInfo, now: number): boolean {
  const state = subscriptionState(recordFromReport(report, now), now);
  return state.status !== info.status || state.plan !== info.plan || state.expiresAt !== info.expiresAt || state.renews !== info.renews;
}
