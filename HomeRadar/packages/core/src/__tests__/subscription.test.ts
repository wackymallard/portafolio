import { describe, expect, it } from "vitest";
import {
  accountIdFor,
  can,
  entitlementsFromSubscriber,
  isAccountId,
  limit,
  nextChange,
  parsePlanReport,
  parseSubscriptionInfo,
  recordFromReport,
  reportFromEntitlements,
  samePlan,
  shownFrom,
  subscriptionState,
  type PlanRecord,
} from "../subscription";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2027, 0, 15, 12);

describe("tiers", () => {
  it("gates features by plan", () => {
    expect(can("free", "remoteAccess")).toBe(false);
    expect(can("plus", "remoteAccess")).toBe(true);
    expect(can("pro", "remoteAccess")).toBe(true);
    expect(limit("free", "historyDays")).toBe(1);
    expect(limit("plus", "historyDays")).toBe(30);
    expect(limit("pro", "historyDays")).toBe(90);
  });
});

describe("account id", () => {
  it("is worked out from the bridge's secret, the same way every time", () => {
    const id = accountIdFor("dG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tdG9rZW4tMTIzNA");
    // Checked independently with Node: sha256("homeradar/account|" + secret), base64url, 22 characters.
    expect(id).toBe("hr_qr_rvDA8cTDO5BGCb9a-th");
    expect(isAccountId(id)).toBe(true);
    expect(accountIdFor("another secret")).not.toBe(id);
    expect(isAccountId("hr_short")).toBe(false);
    expect(isAccountId("$RCAnonymousID:abc")).toBe(false);
  });
});

describe("subscriptionState", () => {
  const plus = (expiresAt: number | null, renews = true): PlanRecord => ({ tier: "plus", expiresAt, renews, checkedAt: NOW - DAY });

  it("is free with no plan: the last 24 hours", () => {
    expect(subscriptionState(null, NOW)).toEqual({ status: "free", tier: "free", plan: null, expiresAt: null, renews: false, keepDays: 1, shownDays: 1, deleteAt: null });
  });

  it("keeps and shows the plan's days while it's active", () => {
    expect(subscriptionState(plus(NOW + DAY), NOW)).toMatchObject({ status: "active", tier: "plus", keepDays: 30, shownDays: 30, deleteAt: null });
    expect(subscriptionState({ ...plus(null), tier: "pro" }, NOW)).toMatchObject({ status: "active", tier: "pro", keepDays: 90 });
  });

  it("never keeps more than the bridge's own limit", () => {
    expect(subscriptionState({ ...plus(null), tier: "pro" }, NOW, 45)).toMatchObject({ keepDays: 45, shownDays: 45 });
    expect(subscriptionState(null, NOW, 45)).toMatchObject({ keepDays: 1 });
  });

  it("after a plan ends: keeps the older history for 7 days but shows only 24 hours, then trims", () => {
    const ended = plus(NOW - 2 * DAY, false);
    const state = subscriptionState(ended, NOW);
    expect(state).toMatchObject({ status: "ended", tier: "free", plan: "plus", keepDays: 30, shownDays: 1, deleteAt: NOW + 5 * DAY });
    expect(nextChange(state)).toBe(NOW + 5 * DAY);
    expect(subscriptionState(ended, NOW + 5 * DAY)).toMatchObject({ status: "free", keepDays: 1, plan: null });
  });

  it("waits longer when a renewal was due and nobody has confirmed it", () => {
    const state = subscriptionState(plus(NOW - 10 * DAY, true), NOW);
    expect(state).toMatchObject({ status: "ended", shownDays: 1, keepDays: 30, deleteAt: NOW + 20 * DAY });
  });

  it("says when it will change on its own", () => {
    expect(nextChange(subscriptionState(plus(NOW + DAY), NOW))).toBe(NOW + DAY);
    expect(nextChange(subscriptionState(plus(null), NOW))).toBeNull();
    expect(nextChange(subscriptionState(null, NOW))).toBeNull();
    expect(shownFrom({ shownDays: 1 }, NOW)).toBe(NOW - DAY);
  });
});

describe("reports", () => {
  it("parses what a phone reports", () => {
    expect(parsePlanReport({ tier: "pro", expiresAt: NOW, renews: true })).toEqual({ tier: "pro", expiresAt: NOW, renews: true });
    expect(parsePlanReport({ tier: "free", expiresAt: NOW, renews: true })).toEqual({ tier: "free", expiresAt: null, renews: false });
    expect(parsePlanReport({ tier: "family", expiresAt: null, renews: false })).toBeNull();
    expect(parsePlanReport({ tier: "plus", expiresAt: "soon", renews: false })).toBeNull();
    expect(parsePlanReport({ tier: "plus", expiresAt: null })).toBeNull();
  });

  it("turns a report into what the bridge remembers", () => {
    expect(recordFromReport({ tier: "free", expiresAt: null, renews: false }, NOW)).toBeNull();
    const record = recordFromReport({ tier: "plus", expiresAt: NOW + DAY, renews: true }, NOW);
    expect(record).toEqual({ tier: "plus", expiresAt: NOW + DAY, renews: true, checkedAt: NOW });
    expect(samePlan(record, { ...record!, checkedAt: 1 })).toBe(true);
    expect(samePlan(record, { ...record!, renews: false })).toBe(false);
    expect(samePlan(null, null)).toBe(true);
    expect(samePlan(record, null)).toBe(false);
  });

  it("validates what the bridge tells phones", () => {
    const info = { accountId: accountIdFor("x"), ...subscriptionState(null, NOW) };
    expect(parseSubscriptionInfo(info)).toEqual(info);
    expect(parseSubscriptionInfo({ ...info, accountId: "me" })).toBeNull();
    expect(parseSubscriptionInfo({ ...info, status: "trial" })).toBeNull();
    expect(parseSubscriptionInfo({ ...info, keepDays: 0 })).toBeNull();
  });
});

describe("reportFromEntitlements", () => {
  it("picks Pro over Plus, and active over ended", () => {
    expect(
      reportFromEntitlements(
        [
          { id: "plus", active: true, expiresAt: NOW + 10 * DAY, renews: true },
          { id: "pro", active: true, expiresAt: NOW + 3 * DAY, renews: false },
        ],
        NOW,
      ),
    ).toEqual({ tier: "pro", expiresAt: NOW + 3 * DAY, renews: false });
    expect(
      reportFromEntitlements(
        [
          { id: "pro", active: false, expiresAt: NOW - DAY, renews: false },
          { id: "plus", active: true, expiresAt: NOW + DAY, renews: true },
        ],
        NOW,
      ),
    ).toEqual({ tier: "plus", expiresAt: NOW + DAY, renews: true });
  });

  it("reports the plan that ended last, or free when there never was one", () => {
    expect(
      reportFromEntitlements(
        [
          { id: "pro", active: false, expiresAt: NOW - 9 * DAY, renews: false },
          { id: "plus", active: false, expiresAt: NOW - DAY, renews: false },
        ],
        NOW,
      ),
    ).toEqual({ tier: "plus", expiresAt: NOW - DAY, renews: false });
    expect(reportFromEntitlements([{ id: "something_else", active: true, expiresAt: null, renews: false }], NOW)).toEqual({ tier: "free", expiresAt: null, renews: false });
    expect(reportFromEntitlements([], NOW)).toEqual({ tier: "free", expiresAt: null, renews: false });
  });

  it("gives a plan the store still counts as paid after its end date another day", () => {
    expect(reportFromEntitlements([{ id: "plus", active: true, expiresAt: NOW - DAY, renews: true }], NOW)).toEqual({ tier: "plus", expiresAt: NOW + DAY, renews: true });
  });
});

describe("entitlementsFromSubscriber", () => {
  const iso = (ms: number) => new Date(ms).toISOString();

  it("reads RevenueCat's subscriber answer", () => {
    const body = {
      request_date_ms: NOW,
      subscriber: {
        entitlements: {
          pro: { expires_date: iso(NOW + 5 * DAY), grace_period_expires_date: null, product_identifier: "homeradar_pro_monthly", purchase_date: iso(NOW - DAY) },
          plus: { expires_date: iso(NOW - 3 * DAY), grace_period_expires_date: null, product_identifier: "homeradar_plus_monthly", purchase_date: iso(NOW - 40 * DAY) },
        },
        subscriptions: {
          homeradar_pro_monthly: { expires_date: iso(NOW + 5 * DAY), unsubscribe_detected_at: null, billing_issues_detected_at: null },
          homeradar_plus_monthly: { expires_date: iso(NOW - 3 * DAY), unsubscribe_detected_at: iso(NOW - 20 * DAY), billing_issues_detected_at: null },
        },
      },
    };
    const list = entitlementsFromSubscriber(body, NOW);
    expect(list).toEqual([
      { id: "pro", active: true, expiresAt: NOW + 5 * DAY, renews: true },
      { id: "plus", active: false, expiresAt: NOW - 3 * DAY, renews: false },
    ]);
    expect(reportFromEntitlements(list!, NOW)).toEqual({ tier: "pro", expiresAt: NOW + 5 * DAY, renews: true });
  });

  it("counts a billing grace period as paid, and a lifetime purchase as never ending", () => {
    const body = {
      subscriber: {
        entitlements: {
          plus: { expires_date: iso(NOW - DAY), grace_period_expires_date: iso(NOW + 2 * DAY), product_identifier: "p" },
          pro: { expires_date: null, product_identifier: "lifetime" },
        },
        subscriptions: { p: { unsubscribe_detected_at: null } },
      },
    };
    expect(entitlementsFromSubscriber(body, NOW)).toEqual([
      { id: "plus", active: true, expiresAt: NOW + 2 * DAY, renews: true },
      { id: "pro", active: true, expiresAt: null, renews: false },
    ]);
  });

  it("knows a customer with nothing, and an answer that isn't one", () => {
    expect(entitlementsFromSubscriber({ subscriber: { entitlements: {}, subscriptions: {} } }, NOW)).toEqual([]);
    expect(entitlementsFromSubscriber({ error: "nope" }, NOW)).toBeNull();
  });
});

describe("protocol", () => {
  it("carries the plan in hello and its own message, and phones' reports", async () => {
    const { toBridgeMessage, toPhoneMessage } = await import("../protocol");
    const subscription = { accountId: accountIdFor("x"), ...subscriptionState(null, NOW) };
    const hello = { type: "hello", bridgeId: "b", bridgeName: "B", version: "0.8.0", protocol: 2, subscription };
    expect(toBridgeMessage(hello)).toMatchObject({ subscription });
    expect(toBridgeMessage({ ...hello, subscription: { nope: true } })).not.toHaveProperty("subscription");
    expect(toBridgeMessage({ type: "subscription", subscription })).toEqual({ type: "subscription", subscription });
    expect(toBridgeMessage({ type: "subscription", subscription: {} })).toBeNull();
    const history = { type: "history", requestId: "r1", ok: true, keepDays: 1, now: NOW, visits: [], truncated: false, shownFrom: NOW - DAY };
    expect(toBridgeMessage(history)).toMatchObject({ shownFrom: NOW - DAY });
    const report = { type: "subscription_report", accountId: subscription.accountId, tier: "plus", expiresAt: NOW + DAY, renews: true };
    expect(toPhoneMessage(report)).toEqual(report);
    expect(toPhoneMessage({ ...report, accountId: "someone" })).toBeNull();
    expect(toPhoneMessage({ ...report, tier: "gold" })).toBeNull();
  });
});
