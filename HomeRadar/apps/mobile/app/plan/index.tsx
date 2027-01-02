import Ionicons from "@expo/vector-icons/Ionicons";
import { formatSize, type Floor, type PlanSummary, type PlanSyncStatus, type UnitSystem } from "@homeradar/core";
import { router } from "expo-router";
import { useEffect } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { Chip } from "@/editor/ui";
import { useSession } from "@/session/SessionProvider";
import { colors, radii } from "@/theme";

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function describe(floor: Floor, units: UnitSystem): string {
  if (!floor.image && !floor.drawn) return "No plan yet";
  if (floor.image && !floor.image.calibrated) return "Picture added · scale not set";
  const parts = [formatSize(floor.widthMm, floor.heightMm, units, { round: "foot" }), count(floor.rooms.length, "room", "rooms")];
  if (floor.sensors.length > 0) parts.push(count(floor.sensors.length, "radar", "radars"));
  return parts.join(" · ");
}

function summary(s: PlanSummary): string {
  const parts = [count(s.floors, "floor", "floors"), count(s.rooms, "room", "rooms"), count(s.radars, "radar", "radars")];
  if (s.pictures > 0) parts.push(count(s.pictures, "picture", "pictures"));
  return parts.join(", ");
}

function when(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** How plan sharing with the bridge is going. */
function SyncCard({
  status,
  bridgeName,
  onChoose,
  onRetry,
}: {
  status: PlanSyncStatus;
  bridgeName: string;
  onChoose(keep: "bridge" | "phone"): void;
  onRetry(): void;
}) {
  let icon: "cloud-done-outline" | "sync-outline" | "alert-circle-outline" | "cloud-offline-outline" = "sync-outline";
  let color: string = colors.muted;
  let text: string;
  switch (status.kind) {
    case "offline":
      icon = "cloud-offline-outline";
      text = `Not connected to ${bridgeName}. Changes are saved on this phone and shared when it reconnects.`;
      break;
    case "checking":
      text = `Checking the plan on ${bridgeName}…`;
      break;
    case "empty":
      text = `Shared with ${bridgeName} once you draw something.`;
      break;
    case "synced":
      icon = "cloud-done-outline";
      color = colors.ok;
      text = `Shared with ${bridgeName}. Saved by ${status.updatedBy} on ${when(status.updatedAt)}.`;
      break;
    case "saving":
      text = status.progress > 0 ? `Sending to ${bridgeName}… ${Math.round(status.progress * 100)}%` : `Saving on ${bridgeName}…`;
      break;
    case "downloading":
      text = `Getting the plan from ${bridgeName}… ${Math.round(status.progress * 100)}%`;
      break;
    case "error":
      icon = "alert-circle-outline";
      color = colors.warn;
      text = status.message;
      break;
    case "conflict":
      icon = "alert-circle-outline";
      color = colors.warn;
      text = status.editedHere
        ? `This plan was changed here and on another phone. Which one should everyone use?`
        : `${bridgeName} already has a plan, and so does this phone. Which one should everyone use?`;
      break;
  }

  return (
    <Card testID="plan-sync">
      <View style={styles.syncRow}>
        <Ionicons name={icon} size={20} color={color} />
        <Txt style={styles.flex} testID="plan-sync-text">
          {text}
        </Txt>
      </View>
      {status.kind === "conflict" ? (
        <>
          <Txt variant="caption">
            On the bridge: {summary(status.theirs)}, saved by {status.theirs.updatedBy} on {when(status.theirs.updatedAt)}.
          </Txt>
          <Txt variant="caption">On this phone: {summary(status.ours)}.</Txt>
          <View style={styles.buttonRow}>
            <Button label="Use the bridge's plan" compact onPress={() => onChoose("bridge")} testID="keep-bridge" />
            <Button label="Use this phone's plan" compact kind="secondary" onPress={() => onChoose("phone")} testID="keep-phone" />
          </View>
          <Txt variant="caption">The other plan is replaced on every phone. This can't be undone.</Txt>
        </>
      ) : null}
      {status.kind === "error" ? <Button label="Try again" kind="secondary" compact onPress={onRetry} /> : null}
    </Card>
  );
}

export default function FloorPlans() {
  const session = useSession();
  const floors = session.homeFloors;

  useEffect(() => {
    // Paired: connect, so the plan is shared with the bridge (and other phones' changes arrive).
    if (session.pairing && session.mode !== "home") session.startHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.pairing]);

  const openMap = () => {
    session.startHome();
    router.dismissTo("/map");
  };

  return (
    <Screen edges={["bottom"]}>
      <Txt muted>
        Make a plan for each floor: draw it on a measured grid, or trace a picture (a photo, a screenshot or an exported
        image). Then add the rooms and place your radars.
      </Txt>

      <View style={styles.unitsRow}>
        <Txt variant="label">Measure in</Txt>
        <View style={styles.chips} accessibilityRole="radiogroup">
          <Chip label="Feet and inches" role="radio" selected={session.units === "imperial"} onPress={() => session.setUnits("imperial")} testID="units-imperial" />
          <Chip label="Metres" role="radio" selected={session.units === "metric"} onPress={() => session.setUnits("metric")} testID="units-metric" />
        </View>
      </View>

      {session.pairing && session.planSync ? (
        <SyncCard
          status={session.planSync}
          bridgeName={session.pairing.bridgeName}
          onChoose={session.resolvePlanConflict}
          onRetry={session.retryPlanSync}
        />
      ) : null}

      {floors.map((floor) => (
        <Pressable
          key={floor.id}
          onPress={() => router.push({ pathname: "/plan/[floorId]", params: { floorId: floor.id } })}
          accessibilityRole="button"
          accessibilityLabel={`${floor.name}, ${describe(floor, session.units)}`}
          testID={`floor-${floor.id}`}
        >
          <Card style={styles.row}>
            <View style={styles.thumb}>
              {floor.image ? (
                <Image source={{ uri: floor.image.uri }} style={styles.thumbImage} resizeMode="contain" />
              ) : (
                <Ionicons name={floor.drawn ? "grid-outline" : "add"} size={24} color={colors.muted} />
              )}
            </View>
            <View style={styles.flex}>
              <Txt variant="heading">{floor.name}</Txt>
              <Txt variant="caption">{describe(floor, session.units)}</Txt>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.muted} />
          </Card>
        </Pressable>
      ))}
      <Button label="Open the map" icon="map-outline" onPress={openMap} disabled={!session.hasHomePlan} testID="open-map" />
      <Txt variant="caption">
        Plans are saved on this phone{session.pairing ? ` and on ${session.pairing.bridgeName}, which shares them with your other paired phones` : ""}.
        Nothing goes to the internet.
      </Txt>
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
  flex: { flex: 1, gap: 2 },
  unitsRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 },
  chips: { flexDirection: "row", gap: 6 },
  syncRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
