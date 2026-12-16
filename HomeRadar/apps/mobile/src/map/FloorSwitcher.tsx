import type { Floor } from "@homeradar/core";
import { Pressable, StyleSheet, View } from "react-native";
import { Txt } from "@/components/Txt";
import { colors, fontFamily, radii } from "@/theme";

export function FloorSwitcher({
  floors,
  selectedId,
  onSelect,
  occupancy,
}: {
  floors: Floor[];
  selectedId: string;
  onSelect: (floorId: string) => void;
  /** People currently on each floor, shown as a small count. */
  occupancy: Map<string, number>;
}) {
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {floors.map((floor) => {
        const selected = floor.id === selectedId;
        const count = occupancy.get(floor.id) ?? 0;
        return (
          <Pressable
            key={floor.id}
            onPress={() => onSelect(floor.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={`${floor.name}${count ? `, ${count} ${count === 1 ? "person" : "people"}` : ""}`}
            style={[styles.tab, selected && styles.selected]}
          >
            <Txt variant="label" style={[styles.text, selected && styles.selectedText]} numberOfLines={1}>
              {floor.name}
            </Txt>
            {count > 0 ? (
              <View style={[styles.badge, selected && styles.badgeSelected]}>
                <Txt variant="caption" style={[styles.badgeText, selected && styles.selectedText]}>
                  {count}
                </Txt>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", backgroundColor: colors.card, borderRadius: radii.md, padding: 4, gap: 4 },
  tab: {
    flex: 1,
    minHeight: 40,
    borderRadius: radii.sm,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 6,
  },
  selected: { backgroundColor: colors.cardRaised },
  text: { color: colors.muted, fontFamily: fontFamily.bodyMedium },
  selectedText: { color: colors.text },
  badge: { minWidth: 18, height: 18, borderRadius: 9, backgroundColor: colors.wall, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  badgeSelected: { backgroundColor: colors.accent },
  badgeText: { fontSize: 11, lineHeight: 14, color: colors.text, fontFamily: fontFamily.bodySemiBold },
});
