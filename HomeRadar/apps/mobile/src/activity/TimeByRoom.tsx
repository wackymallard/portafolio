import { formatDuration, type Person, type PlaceTime } from "@homeradar/core";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Txt } from "@/components/Txt";
import { colors } from "@/theme";

/** Bar thickness, the rounded end, and the surface gap between stacked parts. */
const BAR = 12;
const END_RADIUS = 4;
const GAP = 2;
/** Room kept after the longest bar for its value ("12 h 45 min"). */
const VALUE_ROOM = 92;

export interface TimeByRoomProps {
  totals: PlaceTime[];
  /** Everyone in the household, in their usual order (for colours and names). */
  people: Person[];
  /** Split each bar by person (only when showing two or more people). */
  stacked: boolean;
  /** Bar colour when not stacked: the person shown. */
  color: string;
  /** A short note after the room's name (its floor, or "not on your plan"). */
  caption(total: PlaceTime): string | null;
}

/**
 * Time spent in each room, as ranked horizontal bars, most first. Each value
 * is written at the end of its bar; when the bars are split by person, a line
 * under each names who it was, so nothing depends on colour alone.
 */
export function TimeByRoom({ totals, people, stacked, color, caption }: TimeByRoomProps) {
  const [width, setWidth] = useState(0);
  const byId = new Map(people.map((p) => [p.id, p]));
  const max = totals[0]?.ms ?? 0;

  return (
    <View style={styles.wrap}>
      {stacked ? (
        <View style={styles.legend} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {people.map((person) => (
            <View key={person.id} style={styles.legendItem}>
              <View style={[styles.swatch, { backgroundColor: person.color }]} />
              <Txt variant="caption" color={colors.text}>
                {person.name}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.rows} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} testID="time-by-room">
        {totals.map((total) => {
          const note = caption(total);
          const value = formatDuration(total.ms);
          // Always in household order, so each person's colour sits in the same place on every bar.
          const parts = stacked
            ? people.flatMap((person) => {
                const ms = total.people.find((p) => p.personId === person.id)?.ms ?? 0;
                return ms > 0 ? [{ personId: person.id, ms, color: person.color }] : [];
              })
            : [{ personId: "", ms: total.ms, color }];
          const barWidth = width > 0 && max > 0 ? Math.max(END_RADIUS, ((width - VALUE_ROOM) * total.ms) / max) : 0;
          const fillWidth = Math.max(0, barWidth - GAP * (parts.length - 1));
          const split = stacked ? parts.map((p) => `${byId.get(p.personId)!.name} ${formatDuration(p.ms)}`).join(" · ") : "";
          return (
            <View
              key={total.key}
              style={styles.row}
              accessible
              accessibilityLabel={`${total.place.name}${note ? `, ${note}` : ""}: ${value}${split ? `. ${split}` : ""}`}
              testID={`room-time-${total.key}`}
            >
              <View style={styles.nameLine}>
                <Txt variant="body" numberOfLines={1} style={styles.name}>
                  {total.place.name}
                </Txt>
                {note ? (
                  <Txt variant="caption" numberOfLines={1}>
                    {note}
                  </Txt>
                ) : null}
              </View>
              <View style={styles.barLine}>
                {parts.map((part, i) => (
                  <View
                    key={part.personId || "all"}
                    style={[
                      styles.part,
                      {
                        width: Math.max(1, (fillWidth * part.ms) / total.ms),
                        backgroundColor: part.color,
                        marginLeft: i === 0 ? 0 : GAP,
                      },
                      i === parts.length - 1 && styles.end,
                    ]}
                  />
                ))}
                <Txt variant="label" style={styles.value}>
                  {value}
                </Txt>
              </View>
              {split ? <Txt variant="caption">{split}</Txt> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 10, height: 10, borderRadius: 2 },
  rows: { gap: 14 },
  row: { gap: 4, minHeight: 40 },
  nameLine: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  name: { flexShrink: 1 },
  barLine: { flexDirection: "row", alignItems: "center", minHeight: 18 },
  part: { height: BAR },
  end: { borderTopRightRadius: END_RADIUS, borderBottomRightRadius: END_RADIUS },
  value: { marginLeft: 8 },
});
