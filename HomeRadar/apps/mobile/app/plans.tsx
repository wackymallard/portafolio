import Ionicons from "@expo/vector-icons/Ionicons";
import { PAID_TIERS, TIER_NAMES, TIERS, type PaidTier, type PlanReport, type SubscriptionInfo } from "@homeradar/core";
import Constants from "expo-constants";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { dayWords } from "@/purchases/describe";
import { lookedUp } from "@/purchases/PlanWatcher";
import { appStore } from "@/purchases/store";
import type { PlanOffer } from "@/purchases/types";
import { useSession } from "@/session/SessionProvider";
import { colors, radii } from "@/theme";

const extra = (Constants.expoConfig?.extra ?? {}) as { privacyPolicyUrl?: string; termsUrl?: string };
const NATIVE = Platform.OS === "ios" || Platform.OS === "android";
const STORE_ACCOUNT = Platform.OS === "ios" ? "Apple Account" : "Google Play account";

type Note = { tone: "ok" | "warn"; text: string };

function CurrentPlan({ info }: { info: SubscriptionInfo }) {
  const now = Date.now();
  let title: string;
  let lines: string[];
  if (info.status === "active" && info.plan) {
    const name = TIER_NAMES[info.plan];
    title = `Your plan: ${name}`;
    lines = [
      info.expiresAt === null ? "No end date." : `${info.renews ? "Renews" : "Ends"} ${dayWords(info.expiresAt, now)}.${info.renews ? "" : " It won't renew unless you turn renewal back on under Manage subscription."}`,
      `Activity history: ${info.keepDays} days. The map away from home: included.`,
    ];
  } else if (info.status === "ended" && info.plan && info.expiresAt !== null && info.deleteAt !== null) {
    const name = TIER_NAMES[info.plan];
    title = info.renews ? `${name}: renewal not confirmed yet` : `${name} ended ${dayWords(info.expiresAt, now)}`;
    lines = info.renews
      ? [
          `It was due to renew ${dayWords(info.expiresAt, now)}. Until the store confirms it, the app shows the last 24 hours and the map away from home is off.`,
          `Older history stays on the bridge until ${dayWords(info.deleteAt, now)}. If you renewed, tap Restore purchases.`,
        ]
      : [
          "The app shows the last 24 hours, and the map away from home is off.",
          `Your older history stays on the bridge until ${dayWords(info.deleteAt, now)}, then it's deleted. Subscribe again before then to keep it.`,
        ];
  } else {
    title = "Your plan: Free";
    lines = ["The live map on your home Wi-Fi, and activity from the last 24 hours."];
  }
  return (
    <Card testID="plan-current">
      <Txt variant="heading">{title}</Txt>
      {lines.map((line) => (
        <Txt key={line} muted>
          {line}
        </Txt>
      ))}
    </Card>
  );
}

function TierCard({
  tier,
  info,
  offers,
  busy,
  onBuy,
  onManage,
}: {
  tier: PaidTier;
  info: SubscriptionInfo | null;
  offers: PlanOffer[] | null;
  busy: string | null;
  onBuy: (offer: PlanOffer) => void;
  onManage: () => void;
}) {
  const current = info?.status === "active" && info.plan === tier;
  const otherActive = info?.status === "active" && info.plan !== null && info.plan !== tier;
  const mine = offers?.filter((o) => o.tier === tier) ?? [];
  return (
    <Card testID={`tier-${tier}`} style={current ? styles.currentCard : undefined}>
      <View style={styles.tierHead}>
        <Txt variant="heading">{TIER_NAMES[tier]}</Txt>
        {current ? (
          <View style={styles.chip}>
            <Ionicons name="checkmark" size={14} color={colors.ok} />
            <Txt variant="caption" color={colors.ok}>
              Your plan
            </Txt>
          </View>
        ) : null}
      </View>
      <View style={styles.perks}>
        <Perk icon="time-outline" text={`${TIERS[tier].historyDays} days of activity history`} />
        <Perk icon="globe-outline" text="The map away from home, through the HomeRadar relay (end-to-end encrypted)" />
        <Perk icon="people-outline" text="For everyone paired with your bridge" />
      </View>
      {current ? (
        <Button label="Manage subscription" kind="secondary" icon="settings-outline" compact onPress={onManage} />
      ) : offers === null ? null : mine.length === 0 ? (
        <Txt variant="caption">Not on sale in your store right now.</Txt>
      ) : (
        mine.map((offer) => (
          <View key={offer.id} style={styles.offer}>
            <Button
              label={`${otherActive ? `Switch to ${TIER_NAMES[tier]}` : "Subscribe"}: ${offer.price}${offer.period ? ` a ${offer.period}` : ""}`}
              kind={tier === "plus" && !otherActive ? "primary" : "secondary"}
              onPress={() => onBuy(offer)}
              disabled={busy !== null}
              testID={`buy-${offer.id}`}
            />
            {offer.intro ? (
              <Txt variant="caption" style={styles.center}>
                Starts with {offer.intro}, then {offer.price} {offer.period ? `every ${offer.period}` : ""}
              </Txt>
            ) : null}
          </View>
        ))
      )}
    </Card>
  );
}

function Perk({ icon, text }: { icon: "time-outline" | "globe-outline" | "people-outline"; text: string }) {
  return (
    <View style={styles.perk}>
      <Ionicons name={icon} size={16} color={colors.muted} />
      <Txt muted style={styles.perkText}>
        {text}
      </Txt>
    </View>
  );
}

export default function Plans() {
  const session = useSession();
  const { pairing, subscription: info, startHome, stop } = session;
  const accountId = info?.accountId ?? null;

  // Connect to the bridge for its newest plan (and, the first time, its account).
  const startedHere = useRef(false);
  useEffect(() => {
    if (!session.pairingLoaded || !session.planLoaded || !pairing || session.mode !== null) return;
    startedHere.current = true;
    startHome();
  }, [session.pairingLoaded, session.planLoaded, pairing, session.mode, startHome]);
  useEffect(
    () => () => {
      if (startedHere.current) stop();
    },
    [stop],
  );

  const [offers, setOffers] = useState<PlanOffer[] | null>(null);
  const [offersError, setOffersError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!accountId || !appStore.available) return;
    let cancelled = false;
    setOffersError(null);
    appStore.offers(accountId).then(
      (list) => !cancelled && setOffers(list),
      (error: unknown) => {
        console.warn("HomeRadar: couldn't load the plans", error);
        if (!cancelled) setOffersError("Couldn't load the plans from the store. Check your internet connection and try again.");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [accountId, attempt]);

  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const bridgeName = pairing?.bridgeName ?? "your bridge";
  const live = session.source === "bridge" && session.status === "live";

  /** Passes what the store said on to the bridge, and says what happens next. */
  const tellBridge = (report: PlanReport, done: string) => {
    if (accountId) lookedUp(accountId);
    const sent = session.reportSubscription(report);
    setNote({
      tone: "ok",
      text: sent
        ? `${done} ${bridgeName} has it now: everyone paired with it gets it.`
        : `${done} ${bridgeName} gets it the next time this phone connects to it (or within the hour through the relay, if remote access is on).`,
    });
  };

  const buy = async (offer: PlanOffer) => {
    if (!accountId || busy) return;
    setBusy(offer.id);
    setNote(null);
    try {
      const result = await appStore.buy(accountId, offer.id);
      if (!result.ok) {
        if (!result.cancelled) setNote({ tone: "warn", text: result.message });
        return;
      }
      if (result.report.tier === "free") {
        setNote({ tone: "warn", text: "The purchase went through, but the plan hasn't shown up yet. Tap Restore purchases in a minute." });
        return;
      }
      tellBridge(result.report, `Thank you! ${TIER_NAMES[result.report.tier]} is on.`);
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    if (!accountId || busy) return;
    setBusy("restore");
    setNote(null);
    try {
      const report = await appStore.restore(accountId);
      if (report.tier === "free") {
        setNote({ tone: "warn", text: `No HomeRadar plan was found for this ${STORE_ACCOUNT}.` });
        return;
      }
      tellBridge(report, `Restored ${TIER_NAMES[report.tier]}.`);
    } catch (error) {
      console.warn("HomeRadar: restore failed", error);
      setNote({ tone: "warn", text: "Couldn't reach the store to restore purchases. Check your internet connection and try again." });
    } finally {
      setBusy(null);
    }
  };

  const manage = () => {
    appStore.manage().catch((error: unknown) => console.warn("HomeRadar: couldn't open subscriptions", error));
  };

  const open = (url: string | undefined) => {
    if (url) Linking.openURL(url).catch(() => {});
  };

  // What can't be done yet, and why.
  let blocker: { text: string; action?: { label: string; onPress: () => void } } | null = null;
  let waiting = false;
  if (!session.pairingLoaded) {
    waiting = true;
  } else if (!pairing) {
    blocker = {
      text: "Pair with your bridge first. A plan belongs to the bridge, so everyone paired with it gets it, and it needs no account.",
      action: { label: "Pair with bridge", onPress: () => router.push("/pair") },
    };
  } else if (!info) {
    if (live) {
      blocker = { text: `${bridgeName} is older than this app. Update the HomeRadar Bridge (0.8 or later) to use plans.` };
    } else if (session.status === "error") {
      blocker = {
        text: `Can't reach ${bridgeName}. Open Plans at home the first time, so the app can learn which bridge the plan is for.`,
      };
    } else {
      waiting = true;
    }
  }

  return (
    <Screen edges={["bottom"]}>
      <Txt muted>
        Plans add longer activity history and the map away from home. Whoever buys, everyone paired with {bridgeName}{" "}
        gets it. There are no accounts: purchases are filed under a random ID for your bridge.
      </Txt>

      {info ? <CurrentPlan info={info} /> : null}

      {waiting ? (
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.accent} />
          <Txt muted>Connecting to {bridgeName}…</Txt>
        </View>
      ) : null}

      {blocker ? (
        <Card testID="plans-blocked">
          <Txt>{blocker.text}</Txt>
          {blocker.action ? <Button label={blocker.action.label} kind="secondary" icon="link-outline" onPress={blocker.action.onPress} /> : null}
        </Card>
      ) : null}

      {!NATIVE || !appStore.available ? (
        <Card testID="plans-unavailable">
          <Txt variant="heading">Plus and Pro</Txt>
          <Txt muted>
            Plus: {TIERS.plus.historyDays} days of activity history and the map away from home. Pro: {TIERS.pro.historyDays} days,
            and the map away from home.
          </Txt>
          <Txt>
            {NATIVE ? appStore.unavailableReason : "Plans are sold in the HomeRadar app for iPhone and Android. Once bought, they apply here too."}
          </Txt>
        </Card>
      ) : info ? (
        <>
          {offersError ? (
            <Card>
              <Txt>{offersError}</Txt>
              <Button label="Try again" kind="secondary" icon="refresh" compact onPress={() => setAttempt((n) => n + 1)} />
            </Card>
          ) : offers === null ? (
            <ActivityIndicator color={colors.accent} />
          ) : null}
          {PAID_TIERS.map((tier) => (
            <TierCard key={tier} tier={tier} info={info} offers={offers} busy={busy} onBuy={(o) => void buy(o)} onManage={manage} />
          ))}
          {note ? (
            <View style={[styles.note, note.tone === "warn" && styles.noteWarn]} testID="plans-note">
              <Txt>{note.text}</Txt>
            </View>
          ) : null}
          {busy ? <ActivityIndicator color={colors.accent} /> : null}
          <View style={styles.row}>
            <Button label="Restore purchases" kind="ghost" icon="refresh" compact onPress={() => void restore()} disabled={busy !== null} />
            {info.status === "ended" ? <Button label="Manage subscription" kind="ghost" icon="settings-outline" compact onPress={manage} /> : null}
          </View>
          <Txt variant="caption">
            {Platform.OS === "ios"
              ? "Payment is charged to your Apple Account when you confirm the purchase. Subscriptions renew automatically at the same price and length unless you turn off renewal at least 24 hours before the current period ends; the renewal is charged within the 24 hours before then. Manage or cancel any time in your Apple Account settings (Subscriptions)."
              : "Payment is charged to your Google Play account when you confirm the purchase. Subscriptions renew automatically at the same price and length until you cancel. Manage or cancel any time in Google Play (Payments & subscriptions → Subscriptions)."}{" "}
            When a plan ends, the bridge keeps your older history for 7 more days, then trims it to the last 24 hours.
          </Txt>
        </>
      ) : null}

      <View style={styles.row}>
        {extra.privacyPolicyUrl ? (
          <Button label="Privacy policy" kind="ghost" compact onPress={() => open(extra.privacyPolicyUrl)} />
        ) : null}
        {extra.termsUrl ? <Button label="Terms of use" kind="ghost" compact onPress={() => open(extra.termsUrl)} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "center", paddingVertical: 8 },
  currentCard: { borderWidth: 1, borderColor: colors.ok },
  tierHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: colors.ok,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  perks: { gap: 6 },
  perk: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  perkText: { flex: 1 },
  offer: { gap: 4 },
  center: { textAlign: "center" },
  note: { backgroundColor: colors.cardRaised, borderRadius: radii.md, padding: 12, borderLeftWidth: 3, borderLeftColor: colors.ok },
  noteWarn: { borderLeftColor: colors.warn },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
