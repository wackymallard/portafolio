import { colors, withAlpha, type Person } from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";

function Swatch({ kind, color, initial }: { kind: "person" | "unknown" | "phone" | "radar"; color: string; initial?: string }) {
  if (kind === "radar") {
    return (
      <Svg width={26} height={26} viewBox="-13 -13 26 26" accessibilityElementsHidden importantForAccessibility="no">
        <Circle r={5} fill={withAlpha(colors.warn, 0.35)} stroke={colors.warn} strokeWidth={1.5} />
      </Svg>
    );
  }
  return (
    <Svg width={26} height={26} viewBox="-13 -13 26 26" accessibilityElementsHidden importantForAccessibility="no">
      {kind === "phone" ? (
        <Circle r={12} fill={withAlpha(color, 0.12)} stroke={color} strokeWidth={1.2} strokeDasharray="2.5 2.5" />
      ) : null}
      <Circle
        r={kind === "phone" ? 6.5 : 9}
        fill={kind === "unknown" ? colors.background : color}
        stroke={kind === "unknown" ? colors.unknown : colors.background}
        strokeWidth={1.6}
        strokeDasharray={kind === "unknown" ? "3 2.5" : undefined}
      />
      {kind !== "phone" ? (
        <SvgText
          y={3.6}
          fontSize={kind === "unknown" ? 10 : 9}
          fontFamily={fontFamily.bodySemiBold}
          fill={kind === "unknown" ? colors.unknown : colors.onPerson}
          textAnchor="middle"
        >
          {kind === "unknown" ? "?" : initial}
        </SvgText>
      ) : null}
    </Svg>
  );
}

export function Legend({
  people,
  radarReadings = false,
  unknown = true,
}: {
  people: Person[];
  radarReadings?: boolean;
  /** Show the "Person or pet" entry (off when those dots are hidden). */
  unknown?: boolean;
}) {
  return (
    <View style={styles.wrap} accessibilityRole="summary" accessibilityLabel="Map legend">
      {people.map((person) => (
        <View key={person.id} style={styles.item}>
          <Swatch kind="person" color={person.color} initial={person.initial} />
          <Txt variant="caption" color={colors.text}>
            {person.name}
          </Txt>
        </View>
      ))}
      {unknown ? (
        <View style={styles.item}>
          <Swatch kind="unknown" color={colors.unknown} />
          <Txt variant="caption">Person or pet, radar only</Txt>
        </View>
      ) : null}
      <View style={styles.item}>
        <Swatch kind="phone" color={people[0]?.color ?? colors.accent} />
        <Txt variant="caption">Phone only (room centre)</Txt>
      </View>
      {radarReadings ? (
        <View style={styles.item}>
          <Swatch kind="radar" color={colors.warn} />
          <Txt variant="caption">Radar reading (raw)</Txt>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 4 },
});
