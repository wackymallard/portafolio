import { formatDuration, type Person, type Place, type TimelineEntry } from "@homeradar/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Txt } from "@/components/Txt";
import { colors } from "@/theme";
import { formatClock, formatClockRange } from "./format";

/** Rows shown before "Show all". */
const FIRST_ROWS = 30;

export interface TimelineProps {
  entries: TimelineEntry[];
  people: Person[];
  /** Name the person on each row (when showing everyone in a household of two or more). */
  showPerson: boolean;
  /** A short note after the room's name (its floor, or "not on your plan"). */
  caption(place: Place): string | null;
}

/** The day's room visits, newest first, with the stretches when someone wasn't seen. */
export function Timeline({ entries, people, showPerson, caption }: TimelineProps) {
  const [all, setAll] = useState(false);
  const byId = new Map(people.map((p) => [p.id, p]));
  const shown = all ? entries : entries.slice(0, FIRST_ROWS);

  return (
    <View style={styles.list} testID="timeline">
      {shown.map((entry) => {
        if (entry.kind === "gap") {
          const person = byId.get(entry.personId);
          const who = showPerson && person ? `${person.name} · ` : "";
          const when = entry.ongoing ? `Since ${formatClock(entry.from)}` : formatClockRange(entry.from, entry.until);
          return (
            <View key={`gap-${entry.personId}-${entry.from}`} style={styles.row} accessible testID="timeline-gap">
              <View style={styles.markerColumn}>
                <View style={styles.gapMarker} />
              </View>
              <View style={styles.text}>
                <Txt variant="body" muted>
                  Away or not seen
                </Txt>
                <Txt variant="caption">{`${who}${when}`}</Txt>
              </View>
              <Txt variant="caption">{formatDuration(entry.until - entry.from)}</Txt>
            </View>
          );
        }
        const { visit } = entry;
        const person = byId.get(visit.personId);
        const note = caption(visit);
        const who = showPerson && person ? `${person.name} · ` : "";
        const when = visit.ongoing ? `Since ${formatClock(visit.from)} · still there` : formatClockRange(visit.from, visit.until);
        return (
          <View key={`${visit.personId}-${visit.start}`} style={styles.row} accessible testID="timeline-visit">
            <View style={styles.markerColumn}>
              <View style={[styles.marker, { backgroundColor: person?.color ?? colors.unknown }]} />
            </View>
            <View style={styles.text}>
              <Txt variant="body" numberOfLines={1}>
                {visit.name}
                {note ? <Txt variant="caption">{`  ${note}`}</Txt> : null}
              </Txt>
              <Txt variant="caption">{`${who}${when}`}</Txt>
            </View>
            <Txt variant="label">{formatDuration(visit.until - visit.from)}</Txt>
          </View>
        );
      })}
      {entries.length > shown.length ? (
        <Button label={`Show all ${entries.length}`} kind="secondary" compact onPress={() => setAll(true)} testID="timeline-all" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  markerColumn: { width: 12, alignItems: "center" },
  marker: { width: 10, height: 10, borderRadius: 5 },
  gapMarker: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.muted, borderStyle: "dashed" },
  text: { flex: 1, gap: 2 },
});
