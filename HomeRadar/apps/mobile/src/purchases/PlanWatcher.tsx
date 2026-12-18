import { useEffect, useRef } from "react";
import { useSession } from "@/session/SessionProvider";
import { differs } from "./describe";
import { appStore } from "./store";

/** Look the plan up at most this often per bridge account. */
const LOOK_EVERY_MS = 30 * 60_000;
const lastLook = new Map<string, number>();

/** The Plans screen just told the bridge what the store has: no need to look again soon. */
export function lookedUp(accountId: string): void {
  lastLook.set(accountId, Date.now());
}

/**
 * Keeps the bridge's plan up to date from the app store (milestone 8): a
 * renewal, a cancellation, a refund. Runs while the app is connected to a
 * bridge, and only talks to RevenueCat when that bridge has (or had) a plan,
 * or this phone has bought or restored one for it. A phone that has never
 * looked at plans, with a bridge on Free, never asks.
 *
 * With remote access through the shared relay, the relay also checks; this
 * covers bridges that are only reached at home.
 */
export function PlanWatcher(): null {
  const session = useSession();
  const info = session.source === "bridge" && session.status === "live" ? (session.bridge?.subscription ?? null) : null;
  const key = info ? JSON.stringify(info) : null;
  const infoRef = useRef(info);
  infoRef.current = info;
  const report = session.reportSubscription;

  useEffect(() => {
    const current = infoRef.current;
    if (!current || !appStore.available) return;
    const accountId = current.accountId;
    if (Date.now() - (lastLook.get(accountId) ?? 0) < LOOK_EVERY_MS) return;
    lastLook.set(accountId, Date.now());
    void (async () => {
      if (current.status === "free" && !(await appStore.knows(accountId))) {
        lastLook.delete(accountId);
        return;
      }
      const found = await appStore.lookUp(accountId);
      // Compare with what the bridge says now: it may have changed meanwhile.
      const latest = infoRef.current;
      if (latest?.accountId === accountId && differs(found, latest, Date.now())) report(found);
    })().catch((error: unknown) => {
      lastLook.delete(accountId);
      console.warn("HomeRadar: couldn't look up the plan", error);
    });
  }, [key, report]);

  return null;
}
