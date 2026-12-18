import { activityTimeline, addLocalDays, startOfLocalDay, timeByPlace, visitsInRange, type HistoryAnswer, type HomeConfig, type Place } from "@homeradar/core";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { TimeByRoom } from "@/activity/TimeByRoom";
import { Timeline } from "@/activity/Timeline";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

/** Rooms and timeline rows shown: a wall screen has no "show more". */
const TOP_ROOMS = 5;
const LAST_ENTRIES = 6;
const GAP_MS = 10 * 60_000;
/** As often as a new visit can appear: someone counts as in a room after 30 seconds there. */
const REFRESH_MS = 30_000;

/** Today's activity, from the bridge's history: time per room and the latest moves. */
export function Today({ config, compact }: { config: HomeConfig; compact: boolean }) {
  const { history, historyVersion, status } = useSession();
  const [answer, setAnswer] = useState<{ day: number; version: number; answer: HistoryAnswer } | null>(null);
  const [tick, setTick] = useState(0);
  const askRef = useRef(0);
  const live = status === "live";
  const today = startOfLocalDay(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!live) return;
    const ask = ++askRef.current;
    const version = historyVersion;
    const day = startOfLocalDay(Date.now());
    void history(day, addLocalDays(day, 1)).then((result) => {
      if (askRef.current === ask) setAnswer({ day, version, answer: result });
    });
  }, [live, history, historyVersion, tick]);

  const current = answer && answer.version === historyVersion && answer.day === today ? answer.answer : null;
  const people = config.people;
  const ids = new Set(people.map((p) => p.id));
  const visits = current?.ok ? visitsInRange(current.visits.filter((v) => ids.has(v.personId)), today, addLocalDays(today, 1), current.now) : [];
  const totals = timeByPlace(visits).slice(0, TOP_ROOMS);
  const entries = current?.ok ? activityTimeline(visits, { gapMs: GAP_MS, now: current.now, from: today, to: addLocalDays(today, 1) }).slice(0, LAST_ENTRIES) : [];
  const floorIds = new Set(visits.map((v) => v.floorId).filter(Boolean));
  const caption = (place: Place) => {
    if (!place.roomId) return "not on your plan";
    if (floorIds.size < 2) return null;
    return config.floors.find((f) => f.id === place.floorId)?.name ?? null;
  };

  let body;
  if (!current) {
    body = <Txt muted>{live ? "Asking the bridge…" : "Shows once the bridge is connected."}</Txt>;
  } else if (!current.ok) {
    body = (
      <Txt muted>
        {current.reason === "unsupported"
          ? "This bridge keeps no history. Update it to see today's activity."
          : "Couldn't get today's activity. It tries again in a moment."}
      </Txt>
    );
  } else if (visits.length === 0) {
    body = <Txt muted testID="today-empty">Nothing recorded yet today. A visit counts once someone has been in a room for 30 seconds.</Txt>;
  } else {
    body = (
      <>
        <TimeByRoom totals={totals} people={people} stacked={people.length > 1} color={people[0]?.color ?? colors.accent} caption={(t) => caption(t.place)} />
        {compact ? null : (
          <View style={styles.latest}>
            <Txt variant="label" muted>
              Latest
            </Txt>
            <Timeline entries={entries} people={people} showPerson={people.length > 1} caption={caption} />
          </View>
        )}
      </>
    );
  }

  return (
    <Card testID="today">
      <Txt variant="heading">Today</Txt>
      {body}
    </Card>
  );
}

const styles = StyleSheet.create({
  latest: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.wall, paddingTop: 12 },
});
