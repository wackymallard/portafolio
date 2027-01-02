import Ionicons from "@expo/vector-icons/Ionicons";
import { floorHasPlan, floorsTopDown, placeFrameTargets, type Floor, type Point } from "@homeradar/core";
import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FloorMap } from "@/map/FloorMap";
import { FloorSwitcher } from "@/map/FloorSwitcher";
import { Legend } from "@/map/Legend";
import { describeStatus, StatusChip, StatusMessage } from "@/map/LiveStatus";
import { useDisplayTracks } from "@/map/useDisplayTracks";
import { WhosHome } from "@/map/WhosHome";
import { useSession } from "@/session/SessionProvider";
import { colors, radii } from "@/theme";

function pickDefaultFloor(floors: Floor[], occupiedFloorId: string | undefined): string | undefined {
  return (
    occupiedFloorId ??
    floors.find((f) => f.level === 0 && floorHasPlan(f))?.id ??
    floors.find(floorHasPlan)?.id ??
    floors.find((f) => f.level === 0)?.id ??
    floors[0]?.id
  );
}

export default function MapScreen() {
  const session = useSession();
  const { config, paused, mode, source } = session;
  const hideUnknown = session.unknownDots === "hide";
  // Dots nobody's phone accounts for are left out everywhere when hidden.
  const snapshot = useMemo(
    () =>
      hideUnknown && session.snapshot
        ? { ...session.snapshot, tracks: session.snapshot.tracks.filter((t) => t.personId !== null) }
        : session.snapshot,
    [session.snapshot, hideUnknown],
  );
  const reducedMotion = useReducedMotion();
  const tracks = useDisplayTracks(snapshot, { paused, reducedMotion });
  const [chosenFloorId, setChosenFloorId] = useState<string | null>(null);
  const [mapWidth, setMapWidth] = useState(0);
  /** Raw radar readings on the map: null means the default (on only when the bridge doesn't fuse them). */
  const [rawChoice, setRawChoice] = useState<boolean | null>(null);
  const fused = session.bridge?.live?.tracks !== undefined;
  const showRaw = rawChoice ?? !fused;

  const floors = useMemo(() => (config ? floorsTopDown(config) : []), [config]);
  const occupancy = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of snapshot?.tracks ?? []) counts.set(t.floorId, (counts.get(t.floorId) ?? 0) + 1);
    return counts;
  }, [snapshot]);

  // The map opens on the floor where someone is, then stays there: it doesn't
  // follow people up and down the stairs (the floor tabs count them instead).
  const firstTrackFloor = snapshot?.tracks[0]?.floorId;
  const chosenValid = chosenFloorId !== null && floors.some((f) => f.id === chosenFloorId);
  useEffect(() => {
    if (!chosenValid && firstTrackFloor && floors.some((f) => f.id === firstTrackFloor)) setChosenFloorId(firstTrackFloor);
  }, [chosenValid, firstTrackFloor, floors]);

  if (!config) {
    return (
      <Screen>
        <Txt muted>Starting…</Txt>
      </Screen>
    );
  }

  const floorId = chosenValid ? chosenFloorId! : pickDefaultFloor(floors, firstTrackFloor);
  const floor = floors.find((f) => f.id === floorId);

  // Live: what each placed radar sees, as raw dots, for checking a radar's placement.
  const radarTargets: Point[] = [];
  const hasRadars = source === "bridge" && Boolean(floor?.sensors.length);
  if (hasRadars && showRaw && floor) {
    const frames = new Map((session.bridge?.live?.radars ?? []).map((f) => [f.id, f]));
    for (const sensor of floor.sensors) {
      const frame = frames.get(sensor.entityPrefix);
      if (frame) radarTargets.push(...placeFrameTargets(frame, sensor).map((t) => t.at));
    }
  }

  const statusView = describeStatus(source, session.status, session.bridge);
  // Live data that stopped arriving (bridge or Home Assistant down): keep the last positions, but faded.
  const stale = source === "bridge" && (session.status !== "live" || session.bridge?.live?.ha !== "connected");

  const leave = () => {
    session.stop();
    router.replace("/");
  };

  return (
    <Screen>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Txt variant="title" numberOfLines={1}>
            {config.name}
          </Txt>
          <View style={styles.chips}>
            <StatusChip view={statusView} />
            {paused ? (
              <View style={[styles.chip, { borderColor: colors.wall }]}>
                <Txt variant="caption">Paused</Txt>
              </View>
            ) : null}
          </View>
        </View>
        <Pressable
          onPress={leave}
          accessibilityRole="button"
          accessibilityLabel={mode === "demo" ? "Exit demo" : "Back to start"}
          hitSlop={8}
          style={styles.iconButton}
        >
          <Ionicons name="exit-outline" size={22} color={colors.muted} />
        </Pressable>
      </View>

      <StatusMessage view={statusView} />

      {floors.length > 1 && floorId ? (
        <FloorSwitcher floors={floors} selectedId={floorId} onSelect={setChosenFloorId} occupancy={occupancy} />
      ) : null}

      {floor && floorHasPlan(floor) ? (
        <Card style={styles.mapCard}>
          <View
            style={styles.mapArea}
            onLayout={(e) => setMapWidth(Math.round(e.nativeEvent.layout.width))}
            accessible
            accessibilityRole="image"
            accessibilityLabel={`Map of ${floor.name}. The Who's home list below describes who is where.`}
          >
            {mapWidth > 0 ? (
              <FloorMap
                floor={floor}
                tracks={tracks}
                people={config.people}
                width={mapWidth}
                dimmed={paused || stale}
                darkenImage={session.darkPlan}
                radarTargets={paused ? [] : radarTargets}
              />
            ) : null}
          </View>
          <View style={styles.mapFooter}>
            <Button
              label={paused ? "Resume" : "Pause"}
              icon={paused ? "play" : "pause"}
              kind="secondary"
              compact
              onPress={() => session.setPaused(!paused)}
              testID="pause"
            />
            {floor.image ? (
              <Button
                label={session.darkPlan ? "Plan: dark" : "Plan: original"}
                icon="contrast-outline"
                kind="ghost"
                compact
                onPress={() => session.setDarkPlan(!session.darkPlan)}
                accessibilityHint="Switches the floor plan picture between dark-adapted and its own colours"
              />
            ) : null}
            {hasRadars ? (
              <Button
                label={showRaw ? "Readings: on" : "Readings: off"}
                icon="radio-outline"
                kind="ghost"
                compact
                onPress={() => setRawChoice(!showRaw)}
                accessibilityHint="Shows or hides each radar's raw readings as small orange dots"
                testID="raw-readings"
              />
            ) : null}
            {mode === "home" ? (
              <Button
                label="Edit plan"
                icon="create-outline"
                kind="ghost"
                compact
                onPress={() => router.push({ pathname: "/plan/[floorId]", params: { floorId: floor.id } })}
              />
            ) : null}
          </View>
          <Legend people={config.people} radarReadings={hasRadars && showRaw} unknown={!hideUnknown} />
        </Card>
      ) : floor ? (
        <EmptyState
          icon="image-outline"
          title={`No plan for ${floor.name} yet`}
          body={
            mode === "home"
              ? "Draw this floor on a measured grid, or trace a picture of its plan."
              : "This floor has no plan."
          }
        >
          {mode === "home" ? (
            <Button
              label={`Make a plan for ${floor.name}`}
              icon="create-outline"
              onPress={() => router.push({ pathname: "/plan/[floorId]", params: { floorId: floor.id } })}
            />
          ) : null}
        </EmptyState>
      ) : null}

      {mode === "home" && floor && floorHasPlan(floor) && floor.rooms.length === 0 ? (
        <Txt variant="caption" style={styles.hint}>
          {source === "bridge"
            ? session.direct
              ? "Draw the rooms on your plan, named like your room boxes' rooms, to see people on it."
              : "Draw the rooms on your plan, named like your Home Assistant areas, to see people on it."
            : "Draw the rooms on your plan to see simulated movement on it."}
        </Txt>
      ) : null}

      {floorId ? (
        <WhosHome
          config={config}
          snapshot={snapshot}
          currentFloorId={floorId}
          placements={source === "bridge" ? session.bridge?.placements : undefined}
          stale={stale}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  titleBlock: { flex: 1, gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 2 },
  iconButton: { padding: 8, borderRadius: radii.sm, backgroundColor: colors.card },
  mapCard: { padding: 12 },
  mapArea: { width: "100%" },
  mapFooter: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  hint: { textAlign: "center" },
});
