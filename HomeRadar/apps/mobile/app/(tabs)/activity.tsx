import Ionicons from "@expo/vector-icons/Ionicons";
import {
  TIER_NAMES,
  activityTimeline,
  addLocalDays,
  startOfLocalDay,
  timeByPlace,
  visitsInRange,
  type HistoryAnswer,
  type Place,
  type SubscriptionInfo,
} from "@homeradar/core";
import { router, useIsFocused } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { TimeByRoom } from "@/activity/TimeByRoom";
import { Timeline } from "@/activity/Timeline";
import { formatDayName, formatLongDate } from "@/activity/format";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { Chip } from "@/editor/ui";
import { dayWords } from "@/purchases/describe";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

/** Days the bridge shows until it says otherwise (the last 24 hours on Free). */
const DEFAULT_KEEP_DAYS = 1;
/** Someone unseen for this long gets an "Away or not seen" row. */
const GAP_MS = 10 * 60_000;
/** Today keeps growing: ask again this often while the tab is open. */
const REFRESH_MS = 60_000;

interface Shown {
  answer: HistoryAnswer;
  day: number;
  /** historyVersion when asked: a newer one (history deleted, another bridge) means it's stale. */
  version: number;
}

/** How many days back the day buttons go: to the day holding the oldest moment the bridge shows. */
function oldestOffset(keepDays: number, shownFrom: number | null, today: number): number {
  if (shownFrom === null) return -(keepDays - 1);
  const first = startOfLocalDay(shownFrom);
  let offset = 0;
  while (offset > -400 && addLocalDays(today, offset) > first) offset--;
  return offset;
}

/** What the plan means for this tab, when it limits what's shown; null with a plan on. */
function PlanNote({ info, at }: { info: SubscriptionInfo; at: "top" | "bottom" }) {
  if (info.status === "active") return null;
  if (info.status === "ended" && info.plan && info.expiresAt !== null && info.deleteAt !== null) {
    if (at !== "top") return null;
    const name = TIER_NAMES[info.plan];
    return (
      <Card testID="history-plan-ended" style={styles.planEnded}>
        <Txt variant="heading">{info.renews ? `${name} renewal not confirmed yet` : `${name} ended ${dayWords(info.expiresAt)}`}</Txt>
        <Txt muted>
          Showing the last 24 hours. Your older history stays on the bridge until {dayWords(info.deleteAt)}
          {info.renews ? "; if you renewed, open Plans and tap Restore purchases." : ", then it's deleted. Subscribe again before then to keep it."}
        </Txt>
        <Button label="See plans" kind="secondary" icon="star-outline" compact onPress={() => router.push("/plans")} testID="history-plans" />
      </Card>
    );
  }
  if (at !== "bottom") return null;
  return (
    <Card testID="history-plan-free">
      <Txt variant="heading">Free: the last 24 hours</Txt>
      <Txt muted>Plus keeps 30 days of activity and Pro 90, and both add the map away from home. Everyone paired with your bridge gets it.</Txt>
      <Button label="See plans" kind="secondary" icon="star-outline" compact onPress={() => router.push("/plans")} testID="history-plans" />
    </Card>
  );
}

function DayButton({
  icon,
  label,
  disabled,
  onPress,
  testID,
}: {
  icon: "chevron-back" | "chevron-forward";
  label: string;
  disabled: boolean;
  onPress(): void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [styles.dayButton, pressed && !disabled && styles.pressed, disabled && styles.disabled]}
      testID={testID}
    >
      <Ionicons name={icon} size={22} color={colors.text} />
    </Pressable>
  );
}

export default function ActivityScreen() {
  const { config, mode, source, status, history, clearHistory, historyVersion, subscription } = useSession();
  const focused = useIsFocused();
  const [offset, setOffset] = useState(0);
  const [who, setWho] = useState("all");
  const [tick, setTick] = useState(0);
  const [retry, setRetry] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [loading, setLoading] = useState(false);
  const [keepDays, setKeepDays] = useState(DEFAULT_KEEP_DAYS);
  const [shownFrom, setShownFrom] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);
  const askRef = useRef(0);

  const now = Date.now();
  const today = startOfLocalDay(now);
  const day = addLocalDays(today, offset);
  const nextDay = addLocalDays(day, 1);
  const live = status === "live";
  const keepsHistory = source === "demo" || source === "bridge";
  /** Only today changes by the minute. */
  const todayTick = offset === 0 ? tick : 0;

  // Ask for the day shown whenever it changes, the history changes, the
  // connection comes back, or the tab is opened (and each minute for today).
  useEffect(() => {
    if (!focused || !keepsHistory || !live) return;
    const ask = ++askRef.current;
    const version = historyVersion;
    setLoading(true);
    void history(day, nextDay).then((answer) => {
      if (askRef.current !== ask) return;
      setShown({ answer, day, version });
      if (answer.ok) {
        setKeepDays(answer.keepDays);
        setShownFrom(answer.shownFrom ?? null);
      }
      setLoading(false);
    });
  }, [focused, keepsHistory, live, day, nextDay, historyVersion, history, retry, todayTick]);

  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => setTick((t) => t + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [focused]);

  if (!config) return null;

  if (!keepsHistory) {
    return (
      <Screen>
        <Txt variant="title">Activity</Txt>
        <EmptyState
          icon="time-outline"
          title="History is kept by your bridge"
          body="Once this phone is paired with the bridge, this tab shows which rooms everyone was in: the last 24 hours, or day by day for up to 90 days with a plan. The bridge keeps it at home; nothing goes to the cloud."
        >
          <Button label="Pair with bridge" kind="secondary" icon="qr-code-outline" onPress={() => router.push("/pair")} />
        </EmptyState>
      </Screen>
    );
  }

  const people = config.people;
  const multi = people.length > 1;
  const selected = multi && people.some((p) => p.id === who) ? who : "all";
  const current = shown && shown.version === historyVersion ? shown : null;
  const answer = current?.answer ?? null;
  const oldest = oldestOffset(keepDays, shownFrom, today);
  const plan = source === "bridge" ? subscription : null;
  /** The oldest day shown starts before what the bridge shows: say so. */
  const partDay = shownFrom !== null && day < shownFrom && offset === oldest && offset < 0;

  const ids = new Set(people.map((p) => p.id));
  const visits =
    current && answer?.ok
      ? visitsInRange(
          answer.visits.filter((v) => ids.has(v.personId) && (selected === "all" || v.personId === selected)),
          current.day,
          addLocalDays(current.day, 1),
          answer.now,
        )
      : [];
  const floorIds = new Set(visits.map((v) => v.floorId).filter(Boolean));
  const caption = (place: Place) => {
    if (!place.roomId) return "not on your plan";
    if (floorIds.size < 2) return null;
    return config.floors.find((f) => f.id === place.floorId)?.name ?? null;
  };
  const stacked = multi && selected === "all";
  const barColor = people.find((p) => p.id === (selected === "all" ? people[0]?.id : selected))?.color ?? colors.accent;
  const totals = timeByPlace(visits);
  const entries = answer?.ok && current ? activityTimeline(visits, { gapMs: GAP_MS, now: answer.now, from: current.day, to: addLocalDays(current.day, 1) }) : [];

  const goTo = (next: number) => {
    setOffset(Math.min(0, Math.max(oldest, next)));
    setConfirming(false);
  };

  const onDelete = () => {
    if (clearHistory()) {
      setConfirming(false);
      setClearError(null);
    } else {
      setClearError("Couldn't reach the bridge. Try again once it's connected.");
    }
  };

  let body: ReactNode;
  if (!answer || (answer.ok === false && answer.reason === "offline")) {
    body = live ? (
      <Card>
        <Txt muted>Asking {mode === "demo" ? "the demo" : "the bridge"}…</Txt>
      </Card>
    ) : (
      <EmptyState
        icon="cloud-offline-outline"
        title="Not connected to the bridge"
        body="The history lives on your bridge at home. It shows up here once this phone reconnects to it."
      />
    );
  } else if (!answer.ok) {
    body =
      answer.reason === "unsupported" ? (
        <EmptyState
          icon="arrow-up-circle-outline"
          title="Update your bridge"
          body="This bridge is from before activity history. Update it to version 0.5.0 or later: in Home Assistant, Settings → Add-ons → HomeRadar Bridge → Update; on a computer, get the latest code and start the bridge again."
        />
      ) : (
        <EmptyState
          icon="alert-circle-outline"
          title={answer.reason === "timeout" ? "The bridge didn't answer" : "The bridge couldn't send the history"}
          body={answer.message ?? "Check that the bridge is running, then try again."}
        >
          <Button label="Try again" kind="secondary" icon="refresh" onPress={() => setRetry((r) => r + 1)} testID="history-retry" />
        </EmptyState>
      );
  } else if (visits.length === 0) {
    body = (
      <Card testID="history-empty">
        <Txt variant="heading">{current?.day === today ? "Nothing recorded yet today" : "Nothing recorded on this day"}</Txt>
        <Txt muted>
          A room visit is recorded once someone has been in a room for 30 seconds; walking through doesn't count.
          {mode === "demo" ? "" : " Only people with a phone set up on the bridge are recorded."}
        </Txt>
      </Card>
    );
  } else {
    body = (
      <>
        <Card>
          <Txt variant="heading">Time in each room</Txt>
          <TimeByRoom totals={totals} people={people} stacked={stacked} color={barColor} caption={(t) => caption(t.place)} />
        </Card>
        <Card>
          <Txt variant="heading">Timeline</Txt>
          <Timeline key={`${current?.day}-${selected}`} entries={entries} people={people} showPerson={stacked} caption={caption} />
        </Card>
      </>
    );
  }

  const unsupported = answer?.ok === false && answer.reason === "unsupported";

  return (
    <Screen>
      <Txt variant="title">Activity</Txt>

      <View style={styles.filters}>
        <View style={styles.dayNav}>
          <DayButton icon="chevron-back" label="Previous day" disabled={offset <= oldest} onPress={() => goTo(offset - 1)} testID="day-prev" />
          <View style={styles.dayLabel}>
            <Txt variant="heading" testID="day-name">
              {formatDayName(day, today)}
            </Txt>
            <Txt variant="caption">{formatLongDate(day)}</Txt>
          </View>
          <DayButton icon="chevron-forward" label="Next day" disabled={offset >= 0} onPress={() => goTo(offset + 1)} testID="day-next" />
        </View>
        {multi ? (
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Whose activity">
            <Chip label="Everyone" role="radio" selected={selected === "all"} onPress={() => setWho("all")} testID="activity-who-all" />
            {people.map((person) => (
              <Chip
                key={person.id}
                label={person.name}
                role="radio"
                selected={selected === person.id}
                onPress={() => setWho(person.id)}
                testID={`activity-who-${person.id}`}
              />
            ))}
          </View>
        ) : null}
        {offset <= -2 ? <Button label="Back to today" kind="ghost" compact onPress={() => goTo(0)} testID="day-today" /> : null}
      </View>

      {plan ? <PlanNote info={plan} at="top" /> : null}
      {partDay ? (
        <Txt variant="caption" testID="history-part-day">
          Only the part of this day within the last {keepDays <= 1 ? "24 hours" : `${keepDays} days`} is shown.
        </Txt>
      ) : null}
      {answer?.ok && answer.truncated ? (
        <Txt variant="caption">This day had too many visits to send at once; the earliest ones are left out.</Txt>
      ) : null}
      {!live && answer?.ok ? <Txt variant="caption">Not connected right now: showing what the bridge sent last.</Txt> : null}

      <View style={[styles.data, loading && answer ? styles.loading : null]}>{body}</View>

      {plan ? <PlanNote info={plan} at="bottom" /> : null}

      {unsupported ? null : (
        <Card>
          <Txt variant="heading">About this history</Txt>
          <Txt muted>
            {mode === "demo"
              ? "The demo's past days are made up. Today is recorded from the simulation, kept in memory only, and forgotten when you leave the demo."
              : `Your bridge records which room each person is in and ${keepWords(plan, keepDays)} Nothing is stored on this phone or sent to the cloud.`}
          </Txt>
          {confirming ? (
            <View style={styles.confirm}>
              <Txt>Delete every room visit, for everyone? This can't be undone.</Txt>
              <View style={styles.confirmButtons}>
                <Button label="Cancel" kind="secondary" compact onPress={() => setConfirming(false)} testID="history-delete-cancel" />
                <Button label="Delete history" kind="danger" compact icon="trash-outline" onPress={onDelete} testID="history-delete-yes" />
              </View>
            </View>
          ) : (
            <Button
              label="Delete activity history"
              kind="danger"
              compact
              icon="trash-outline"
              disabled={!live}
              onPress={() => {
                setClearError(null);
                setConfirming(true);
              }}
              testID="history-delete"
            />
          )}
          {clearError ? <Txt color={colors.danger}>{clearError}</Txt> : null}
        </Card>
      )}
    </Screen>
  );
}

/** How long the bridge keeps history, from its plan (or what an older bridge said). */
function keepWords(plan: SubscriptionInfo | null, keepDays: number): string {
  if (!plan) return keepDays <= 1 ? "keeps the last 24 hours, then deletes it." : `keeps it for ${keepDays} days, then deletes it.`;
  if (plan.status === "active") return `keeps it for ${plan.keepDays} days, then deletes it.`;
  if (plan.status === "ended" && plan.deleteAt !== null) {
    return `keeps it for ${plan.keepDays} days until ${dayWords(plan.deleteAt)}; after that, only the last 24 hours.`;
  }
  return "keeps the last 24 hours, then deletes it.";
}

const styles = StyleSheet.create({
  planEnded: { borderWidth: 1, borderColor: colors.warn },
  filters: { gap: 12 },
  dayNav: { flexDirection: "row", alignItems: "center", gap: 8 },
  dayButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.card,
  },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.35 },
  dayLabel: { flex: 1, alignItems: "center", gap: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  data: { gap: 16 },
  loading: { opacity: 0.55 },
  confirm: { gap: 12 },
  confirmButtons: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
});
