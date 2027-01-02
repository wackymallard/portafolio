import { colors, formatDuration, type PersonPlacement } from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { Chip } from "@/editor/ui";
import { buildRows, UNKNOWN_NAME } from "@/map/WhosHome";
import { useSession } from "@/session/SessionProvider";

function Field({ label, value, mono, testID }: { label: string; value: string; mono?: boolean; testID?: string }) {
  return (
    <View style={styles.field}>
      <Txt variant="caption">{label}</Txt>
      <Txt variant={mono ? "mono" : "body"} selectable testID={testID}>
        {value}
      </Txt>
    </View>
  );
}

/** The raw readings behind one person's position, so a wrong room can be traced. */
function RawPresence({ placement, now, personId }: { placement: PersonPlacement | undefined; now: number; personId: string }) {
  const presence = placement?.presence;
  if (!presence) return <Field label="Phone's room" value="Waiting for the bridge…" />;
  const state = presence.state === null ? "Phone sensor not found" : JSON.stringify(presence.state);
  const area = presence.areaId
    ? `${presence.areaName} (${presence.areaId})`
    : presence.areaName
      ? `No area called “${presence.areaName}”`
      : "None";
  const match = placement?.match;
  const room = match
    ? `${match.room.name} · ${match.floor.name}${match.via === "link" ? " (linked)" : " (same name)"}`
    : "No room on your plan";
  return (
    <>
      <Field label="Phone's room" value={state} mono testID={`raw-state-${personId}`} />
      <Field label="Area" value={area} />
      <Field label="Room on your plan" value={room} testID={`raw-room-${personId}`} />
      {presence.since ? <Field label="Last changed" value={`${formatDuration(now - presence.since)} ago`} /> : null}
    </>
  );
}

export default function PeopleScreen() {
  const { config, snapshot, mode, source, bridge, direct, unknownDots, setUnknownDots } = useSession();
  if (!config) return null;
  const live = source === "bridge";
  const placements = live ? bridge?.placements : undefined;
  const rows = new Map(buildRows(config, snapshot, "", placements).map((r) => [r.key, r]));
  const now = bridge?.live?.ts ?? Date.now();

  return (
    <Screen>
      <Txt variant="title">People</Txt>
      <Txt muted>
        {mode === "demo"
          ? "The pretend household in the sample house."
          : live
            ? direct
              ? "Each person follows their phone. Add people under Set up, on the start screen."
              : "People are set up on the bridge's setup page. Each one follows their phone's Bermuda area sensor."
            : "Simulated until you pair the bridge. Each person is matched to their phone's Bermuda area sensor."}
      </Txt>
      {live && config.people.length === 0 ? (
        <EmptyState
          icon="people-outline"
          title={bridge?.home ? "No people yet" : "Waiting for the bridge"}
          body={
            direct
              ? "Add each person and their phone under Set up, on the start screen. They show up here right away."
              : "On the bridge's setup page (http://localhost:8099 on the computer running it), add each person with their phone's Bermuda area sensor. They show up here right away."
          }
        />
      ) : null}
      {config.people.map((person) => {
        const row = rows.get(person.id);
        return (
          <Card key={person.id} style={styles.card}>
            <View style={styles.top}>
              <View style={[styles.dot, { backgroundColor: person.color }]}>
                <Txt variant="label" color={colors.onPerson}>
                  {person.initial}
                </Txt>
              </View>
              <View style={styles.text}>
                <Txt variant="heading">{person.name}</Txt>
                <Txt variant="caption">
                  {row ? `${row.place} · ${row.source}${row.status ? ` · ${row.status}` : ""}` : "No data yet"}
                </Txt>
              </View>
            </View>
            {person.phoneAreaEntity ? (
              <Field label="Phone sensor (Bermuda)" value={person.phoneAreaEntity} mono />
            ) : null}
            {live ? <RawPresence placement={placements?.get(person.id)} now={now} personId={person.id} /> : null}
          </Card>
        );
      })}
      <Card style={styles.card}>
        <Txt variant="heading">Dots without a phone</Txt>
        <Txt muted>
          When a radar sees someone whose phone isn't in that room (a visitor, someone who left their phone in another
          room, or your dog), the map shows a dashed “?” dot.
        </Txt>
        <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Dots without a phone">
          <Chip
            label={`Show as “${UNKNOWN_NAME}”`}
            role="radio"
            selected={unknownDots === "show"}
            onPress={() => setUnknownDots("show")}
            testID="unknown-show"
          />
          <Chip label="Hide" role="radio" selected={unknownDots === "hide"} onPress={() => setUnknownDots("hide")} testID="unknown-hide" />
        </View>
      </Card>
      <Txt variant="caption">
        {mode === "demo"
          ? "In the demo, a visitor walks in now and then: a “?” dot, since their phone isn't one of the household's."
          : live
            ? "If someone is in the wrong room, compare the phone's room above with your room names, or link the room to an area in the plan editor."
            : "Pair the bridge to see real people."}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  field: { gap: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
