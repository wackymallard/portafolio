import { colors } from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { buildRows } from "@/map/WhosHome";
import { useSession } from "@/session/SessionProvider";

export default function PeopleScreen() {
  const { config, snapshot, mode } = useSession();
  if (!config) return null;
  const rows = new Map(buildRows(config, snapshot, "").map((r) => [r.key, r]));

  return (
    <Screen>
      <Txt variant="title">People</Txt>
      <Txt muted>
        {mode === "demo"
          ? "The pretend household in the sample house."
          : "Each person is matched to their phone's Bermuda area sensor in Home Assistant."}
      </Txt>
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
              <View style={styles.entity}>
                <Txt variant="caption">Phone (Bermuda)</Txt>
                <Txt variant="mono" selectable>
                  {person.phoneAreaEntity}
                </Txt>
              </View>
            ) : null}
          </Card>
        );
      })}
      <Txt variant="caption">
        {mode === "demo"
          ? "Unknown visitors appear on the map when a radar sees someone whose phone isn't in that room."
          : "Adding and editing people moves to the bridge, which reads them from Home Assistant."}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  dot: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  text: { flex: 1, gap: 2 },
  entity: { gap: 2 },
});
