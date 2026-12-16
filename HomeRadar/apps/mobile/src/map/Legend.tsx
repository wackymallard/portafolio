import { colors, withAlpha, type Person } from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";

function Swatch({ kind, color, initial }: { kind: "person" | "unknown" | "phone"; color: string; initial?: string }) {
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

export function Legend({ people }: { people: Person[] }) {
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
      <View style={styles.item}>
        <Swatch kind="unknown" color={colors.unknown} />
        <Txt variant="caption">Unknown, radar only</Txt>
      </View>
      <View style={styles.item}>
        <Swatch kind="phone" color={people[0]?.color ?? colors.accent} />
        <Txt variant="caption">Phone only (room centre)</Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 4 },
});
