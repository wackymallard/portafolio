import { reportFromEntitlements, type PlanReport } from "@homeradar/core";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Linking, Platform } from "react-native";
import Purchases, { DEVICE_IDENTIFIER_COLLECTION_MODE, PURCHASES_ERROR_CODE, type CustomerInfo, type PurchasesPackage } from "react-native-purchases";
import { introWords, periodWords, tierFromNames } from "./format";
import type { AppStore, BuyResult, PlanOffer } from "./types";

/**
 * Plans through RevenueCat, on iPhone (App Store) and Android (Google Play).
 *
 * RevenueCat files purchases under an "App User ID": here, the bridge's
 * account ID (random, worked out on the bridge; no name or email). So a plan
 * bought on one phone shows up for every phone paired with the same bridge.
 *
 * Kept small on purpose: no attribution, no device identifiers sent by the
 * SDK on its own (MANUAL_ONLY), no diagnostics, no ad events. The SDK is only
 * set up the first time it's needed.
 */

const extra = (Constants.expoConfig?.extra ?? {}) as { revenueCat?: { appleApiKey?: string; googleApiKey?: string } };
const apiKey = (Platform.OS === "ios" ? extra.revenueCat?.appleApiKey : Platform.OS === "android" ? extra.revenueCat?.googleApiKey : "") ?? "";

/** Which account this phone has dealt with the store for (so it keeps the bridge up to date after a purchase). */
const KNOWN_KEY = "homeradar.storeAccount";
const SECURE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

let configuredFor: string | null = null;
let switching: Promise<void> = Promise.resolve();
/** Packages from the last offers() call, by id, to buy with. */
const packages = new Map<string, PurchasesPackage>();

/** Sets up RevenueCat for this account, or switches to it (the phone was paired with another bridge). */
function switchTo(accountId: string): Promise<void> {
  const next = switching.then(async () => {
    if (configuredFor === accountId) return;
    if (configuredFor === null) {
      Purchases.configure({
        apiKey,
        appUserID: accountId,
        diagnosticsEnabled: false,
        adTrackingEnabled: false,
        deviceIdentifierCollectionMode: DEVICE_IDENTIFIER_COLLECTION_MODE.MANUAL_ONLY,
      });
    } else {
      await Purchases.logIn(accountId);
    }
    configuredFor = accountId;
    await remember(accountId);
  });
  switching = next.catch(() => {});
  return next;
}

async function remember(accountId: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(KNOWN_KEY, accountId, SECURE);
  } catch {
    // Only means this phone won't check the plan by itself next time.
  }
}

function reportFrom(info: CustomerInfo): PlanReport {
  const all = Object.values(info.entitlements.all).map((e) => ({
    id: e.identifier,
    active: e.isActive,
    expiresAt: e.expirationDateMillis,
    renews: e.willRenew,
  }));
  return reportFromEntitlements(all, Date.now());
}

function failure(error: unknown): BuyResult {
  const e = error as { code?: string; userCancelled?: boolean | null; message?: string };
  if (e.userCancelled || e.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR) return { ok: false, cancelled: true, message: "" };
  if (e.code === PURCHASES_ERROR_CODE.PAYMENT_PENDING_ERROR) {
    return { ok: false, cancelled: false, message: "The purchase is waiting for approval (Ask to Buy, or a pending payment). The plan starts once it goes through." };
  }
  if (e.code === PURCHASES_ERROR_CODE.NETWORK_ERROR) return { ok: false, cancelled: false, message: "No internet connection. Try again when you're online." };
  if (e.code === PURCHASES_ERROR_CODE.PURCHASE_NOT_ALLOWED_ERROR) return { ok: false, cancelled: false, message: "Purchases aren't allowed on this device (Screen Time or parental controls)." };
  return { ok: false, cancelled: false, message: e.message || "The purchase didn't go through." };
}

/**
 * On Google Play, switching plans (Plus to Pro, monthly to yearly) has to
 * name the subscription being replaced, or the old one keeps billing too.
 * The App Store does this by itself within the subscription group.
 */
async function changingFrom(pkg: PurchasesPackage): Promise<{ oldProductIdentifier: string } | null> {
  if (Platform.OS !== "android") return null;
  const info = await Purchases.getCustomerInfo();
  const old = info.activeSubscriptions.find((id) => id !== pkg.product.identifier);
  // Play ids look like "subscription:base-plan"; RevenueCat wants the subscription part.
  return old ? { oldProductIdentifier: old.split(":")[0]! } : null;
}

const ORDER: Record<string, number> = { plus: 0, pro: 1 };
const monthsIn = (iso: string | null) => {
  const m = /^P(\d+)([DWMY])$/.exec(iso ?? "");
  if (!m) return 99;
  return Number(m[1]) * { D: 1 / 30, W: 1 / 4, M: 1, Y: 12 }[m[2] as "D" | "W" | "M" | "Y"];
};

/** Expo Go can't make real purchases: plans need a development or store build. */
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

export const appStore: AppStore = {
  available: apiKey !== "" && !inExpoGo,
  unavailableReason: inExpoGo
    ? "Plans can't be bought in Expo Go. Use a development build or the App Store / Google Play version."
    : apiKey
      ? null
      : "This build of HomeRadar can't sell plans yet (no RevenueCat key in apps/mobile/release.json).",

  async knows(accountId) {
    if (!apiKey) return false;
    try {
      return (await SecureStore.getItemAsync(KNOWN_KEY, SECURE)) === accountId;
    } catch {
      return false;
    }
  },

  async lookUp(accountId) {
    await switchTo(accountId);
    return reportFrom(await Purchases.getCustomerInfo());
  },

  async offers(accountId) {
    await switchTo(accountId);
    const offerings = await Purchases.getOfferings();
    const list: (PlanOffer & { months: number })[] = [];
    packages.clear();
    for (const pkg of offerings.current?.availablePackages ?? []) {
      const tier = tierFromNames(pkg.identifier, pkg.product.identifier);
      if (!tier) continue;
      packages.set(pkg.identifier, pkg);
      list.push({
        id: pkg.identifier,
        tier,
        price: pkg.product.priceString,
        period: periodWords(pkg.product.subscriptionPeriod),
        intro: introWords(pkg.product.introPrice),
        months: monthsIn(pkg.product.subscriptionPeriod),
      });
    }
    return list.sort((a, b) => ORDER[a.tier]! - ORDER[b.tier]! || a.months - b.months).map(({ months: _m, ...offer }) => offer);
  },

  async buy(accountId, offerId) {
    const pkg = packages.get(offerId);
    if (!pkg) return { ok: false, cancelled: false, message: "That plan isn't on offer any more. Go back and try again." };
    try {
      await switchTo(accountId);
      const { customerInfo } = await Purchases.purchasePackage(pkg, null, await changingFrom(pkg));
      return { ok: true, report: reportFrom(customerInfo) };
    } catch (error) {
      return failure(error);
    }
  },

  async restore(accountId) {
    await switchTo(accountId);
    return reportFrom(await Purchases.restorePurchases());
  },

  async manage() {
    try {
      await Purchases.showManageSubscriptions();
    } catch {
      const url = Platform.OS === "ios" ? "https://apps.apple.com/account/subscriptions" : "https://play.google.com/store/account/subscriptions";
      await Linking.openURL(url);
    }
  },
};
