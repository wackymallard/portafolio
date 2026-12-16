import Ionicons from "@expo/vector-icons/Ionicons";
import { formatMetres, type Floor } from "@homeradar/core";
import { router } from "expo-router";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useSession } from "@/session/SessionProvider";
import { colors, radii } from "@/theme";

function describe(floor: Floor): string {
  if (!floor.image) return "No plan yet";
  if (!floor.image.calibrated) return "Scale not set";
  const size = `${formatMetres(floor.widthMm)} × ${formatMetres(floor.heightMm)}`;
  const rooms = floor.rooms.length === 1 ? "1 room" : `${floor.rooms.length} rooms`;
  return `${size} · ${rooms}`;
}

export default function FloorPlans() {
  const session = useSession();
  const floors = session.homeFloors;

  const openMap = () => {
    session.startHome();
    router.dismissTo("/map");
  };

  return (
    <Screen edges={["bottom"]}>
      <Txt muted>
        Upload a picture of each floor's plan: a photo, a screenshot or an exported PNG or JPEG. For a PDF, take a
        screenshot first. Everything stays on this phone.
      </Txt>
      {floors.map((floor) => (
        <Pressable
          key={floor.id}
          onPress={() => router.push({ pathname: "/plan/[floorId]", params: { floorId: floor.id } })}
          accessibilityRole="button"
          accessibilityLabel={`${floor.name}, ${describe(floor)}`}
          testID={`floor-${floor.id}`}
        >
          <Card style={styles.row}>
            <View style={styles.thumb}>
              {floor.image ? (
                <Image source={{ uri: floor.image.uri }} style={styles.thumbImage} resizeMode="contain" />
              ) : (
                <Ionicons name="image-outline" size={24} color={colors.muted} />
              )}
            </View>
            <View style={styles.text}>
              <Txt variant="heading">{floor.name}</Txt>
              <Txt variant="caption">{describe(floor)}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.muted} />
          </Card>
        </Pressable>
      ))}
      <Button
        label="Open the map"
        icon="map-outline"
        onPress={openMap}
        disabled={!session.hasHomePlan}
        testID="open-map"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  thumb: {
    width: 64,
    height: 48,
    borderRadius: radii.sm,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  thumbImage: { width: 64, height: 48 },
  text: { flex: 1, gap: 2 },
});
