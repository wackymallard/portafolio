import Ionicons from "@expo/vector-icons/Ionicons";
import { floorHasPlan, floorsTopDown } from "@homeradar/core";
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Txt } from "@/components/Txt";
import { canGoFullscreen, isFullscreen, keepScreenOn, takePairingFromAddress, toggleFullscreen } from "@/dashboard/browser";
import { fitFloors } from "@/dashboard/layout";
import { Today } from "@/dashboard/Today";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { FloorMap } from "@/map/FloorMap";
import { describeStatus, StatusChip } from "@/map/LiveStatus";
import { useDisplayTracks } from "@/map/useDisplayTracks";
import { WhosHome } from "@/map/WhosHome";
import { useSession } from "@/session/SessionProvider";
import { colors, fontFamily, radii } from "@/theme";

/**
 * The wall-screen dashboard (milestone 6), for a tablet or computer browser:
 * every floor at once, who's home, and today's activity. It only looks; plans
 * are drawn in the phone app. Opened at /app/dashboard on the bridge (home
 * network) or on your relay (anywhere).
 */

const GAP = 12;
const LABEL_HEIGHT = 30;
const PAD = 16;
/** Dimmed between these hours; a tap brightens it for a while. */
const NIGHT_FROM = 23;
const NIGHT_UNTIL = 6;
const WAKE_MS = 2 * 60_000;

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" });

function PairScreen({ error, onPair, removed, onForget }: { error: string | null; onPair(link: string): void; removed: boolean; onForget(): void }) {
  const [text, setText] = useState("");
  return (
    <View style={styles.center}>
      <Card style={styles.pairCard} testID="dashboard-pair">
        <Txt variant="title">{removed ? "This screen was removed" : "Pair this screen"}</Txt>
        {removed ? (
          <>
            <Txt muted>The bridge doesn't know this screen any more. Forget the old pairing, then pair it again.</Txt>
            <Button label="Forget and pair again" icon="refresh" onPress={onForget} testID="dashboard-forget" />
          </>
        ) : (
          <>
            <Txt muted>
              On the computer running the HomeRadar Bridge, open its setup page and choose Pair a screen. Then scan the code with this
              tablet's camera, or open the address it shows here. This screen can look, but not change anything.
            </Txt>
            <Txt variant="label">Or paste the pairing address</Txt>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="http://…/app/dashboard#pair=… or homeradar://pair?…"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
              accessibilityLabel="Pairing address"
              testID="dashboard-pair-input"
            />
            <Button
              label="Pair"
              icon="link-outline"
              disabled={!text.trim()}
              onPress={() => {
                const raw = text.trim();
                const fragment = /#pair=(.+)$/.exec(raw);
                let link = raw;
                try {
                  if (fragment) link = decodeURIComponent(fragment[1]!);
                } catch {
                  // Leave it as typed; pairing explains what's wrong.
                }
                onPair(link);
              }}
              testID="dashboard-pair-button"
            />
          </>
        )}
        {error ? (
          <Txt color={colors.danger} testID="dashboard-pair-error" accessibilityLiveRegion="polite">
            {error}
          </Txt>
        ) : null}
      </Card>
    </View>
  );
}

export default function DashboardScreen() {
  const session = useSession();
  const { config, pairing, pairingLoaded, planLoaded, mode, source, status, bridge, planSync } = session;
  const [pairError, setPairError] = useState<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [floorsBox, setFloorsBox] = useState({ width: 0, height: 0 });
  const [now, setNow] = useState(Date.now());
  const [wokenUntil, setWokenUntil] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [addressChecked, setAddressChecked] = useState(false);
  const reducedMotion = useReducedMotion();

  // Opened from the setup page's code: pair with the link after #pair=.
  useEffect(() => {
    if (!pairingLoaded || addressChecked) return;
    setAddressChecked(true);
    const link = takePairingFromAddress();
    if (link) void session.pairBridge(link, { screen: true }).then((r) => setPairError(r.ok ? null : r.error));
  }, [pairingLoaded, addressChecked, session]);

  // Show the bridge's data as soon as there's a pairing; nothing simulated here.
  useEffect(() => {
    if (!pairingLoaded || !planLoaded || !addressChecked) return;
    if (pairing && mode !== "home") session.startHome();
    if (!pairing && mode !== null) session.stop();
  }, [pairingLoaded, planLoaded, addressChecked, pairing, mode, session]);

  // A screen always shows the bridge's plan.
  useEffect(() => {
    if (planSync?.kind === "conflict") session.resolvePlanConflict("bridge");
  }, [planSync, session]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const lock = keepScreenOn();
    return () => lock.release();
  }, []);

  useEffect(() => {
    const d = (globalThis as { document?: { addEventListener(t: string, l: () => void): void; removeEventListener(t: string, l: () => void): void } }).document;
    if (!d) return;
    const update = () => setFullscreen(isFullscreen());
    d.addEventListener("fullscreenchange", update);
    d.addEventListener("webkitfullscreenchange", update);
    return () => {
      d.removeEventListener("fullscreenchange", update);
      d.removeEventListener("webkitfullscreenchange", update);
    };
  }, []);

  const snapshot = useMemo(
    () =>
      session.unknownDots === "hide" && session.snapshot
        ? { ...session.snapshot, tracks: session.snapshot.tracks.filter((t) => t.personId !== null) }
        : session.snapshot,
    [session.snapshot, session.unknownDots],
  );
  const tracks = useDisplayTracks(snapshot, { paused: false, reducedMotion });
  const floors = useMemo(() => (config ? floorsTopDown(config).filter(floorHasPlan) : []), [config]);
  const counts = useMemo(() => {
    const byFloor = new Map<string, number>();
    for (const t of snapshot?.tracks ?? []) byFloor.set(t.floorId, (byFloor.get(t.floorId) ?? 0) + 1);
    return byFloor;
  }, [snapshot]);

  const hour = new Date(now).getHours();
  const dim = (hour >= NIGHT_FROM || hour < NIGHT_UNTIL) && now > wokenUntil;
  const wide = size.width >= 900 && size.width >= size.height * 1.1;
  const sideWidth = Math.round(Math.min(420, Math.max(320, size.width * 0.3)));

  const root = (content: React.ReactNode) => (
    <View style={styles.root} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })} testID="dashboard">
      {content}
    </View>
  );

  if (!pairingLoaded || !addressChecked) return root(<Txt muted style={styles.loading}>Starting…</Txt>);
  if (!pairing || bridge?.errorCode === "unpaired") {
    return root(
      <PairScreen
        error={pairError}
        removed={Boolean(pairing)}
        onPair={(link) => void session.pairBridge(link, { screen: true }).then((r) => setPairError(r.ok ? null : r.error))}
        onForget={() => void session.forgetBridge()}
      />,
    );
  }
  if (!config || source !== "bridge") return root(<Txt muted style={styles.loading}>Connecting to the bridge…</Txt>);

  const statusView = describeStatus(source, status, bridge);
  const stale = status !== "live" || bridge?.live?.ha !== "connected";

  // The floors fill their area: the whole main column when wide, most of the height otherwise.
  const area = wide ? floorsBox : { width: Math.max(0, size.width - PAD * 2), height: size.width >= 600 ? size.height * 0.62 : 10_000 };
  const fit = fitFloors(floors, area.width, area.height, { gap: GAP, labelHeight: LABEL_HEIGHT });

  const floorGrid = floors.length ? (
    <View style={[styles.grid, { width: fit.columns * fit.mapWidth + (fit.columns - 1) * GAP }]} testID="dashboard-floors">
      {floors.map((floor) => {
        const count = counts.get(floor.id) ?? 0;
        return (
          <View key={floor.id} style={{ width: fit.mapWidth }} testID={`dashboard-floor-${floor.id}`}>
            <View style={styles.floorLabel}>
              <Txt variant="label">{floor.name}</Txt>
              <Txt variant="caption" muted testID={`dashboard-count-${floor.id}`}>
                {count === 0 ? "nobody" : count === 1 ? "1 here" : `${count} here`}
              </Txt>
            </View>
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={`Map of ${floor.name}. Who's home lists who is where.`}
              style={styles.map}
            >
              {fit.mapWidth > 0 ? (
                <FloorMap floor={floor} tracks={tracks} people={config.people} width={fit.mapWidth} dimmed={stale} darkenImage={session.darkPlan} />
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  ) : (
    <EmptyState
      icon="image-outline"
      title="No floor plan yet"
      body="Draw your floors in the HomeRadar app on your phone. Once it's shared with the bridge, every floor shows here."
    />
  );

  const side = (
    <>
      <WhosHome config={config} snapshot={snapshot} currentFloorId="" placements={bridge?.placements} stale={stale} />
      <Today config={config} compact={!wide && size.width < 600} />
    </>
  );

  const header = (
    <View style={styles.header}>
      <View style={styles.titleBlock}>
        <Txt variant="title" numberOfLines={1}>
          {config.name}
        </Txt>
        <View style={styles.chips}>
          <StatusChip view={statusView} />
        </View>
      </View>
      <View style={styles.clock} accessible accessibilityLabel={`${timeFormat.format(now)}, ${dateFormat.format(now)}`}>
        <Txt style={styles.time} testID="dashboard-clock">
          {timeFormat.format(now)}
        </Txt>
        <Txt variant="caption" muted>
          {dateFormat.format(now)}
        </Txt>
      </View>
      {canGoFullscreen() ? (
        <Pressable
          onPress={toggleFullscreen}
          accessibilityRole="button"
          accessibilityLabel={fullscreen ? "Leave full screen" : "Full screen"}
          hitSlop={8}
          style={styles.iconButton}
          testID="dashboard-fullscreen"
        >
          <Ionicons name={fullscreen ? "contract-outline" : "expand-outline"} size={22} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );

  const message =
    statusView.message && !statusView.pairAgain ? (
      <Card style={[styles.message, { borderColor: statusView.color }]}>
        <Txt accessibilityLiveRegion="polite">{statusView.message}</Txt>
      </Card>
    ) : null;

  return root(
    <>
      {wide ? (
        <View style={styles.wide}>
          <View style={styles.mainColumn}>
            {header}
            {message}
            <View style={styles.floorsArea} onLayout={(e) => setFloorsBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
              {floorGrid}
            </View>
          </View>
          {/* A ScrollView grows by default: keep the side column at its width so the maps get the rest. */}
          <ScrollView style={{ width: sideWidth, flexGrow: 0, flexShrink: 0 }} contentContainerStyle={styles.sideColumn}>
            {side}
          </ScrollView>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.stacked}>
          {header}
          {message}
          <View style={styles.floorsStacked}>{floorGrid}</View>
          <View style={size.width >= 600 ? styles.sideRow : styles.sideStack}>{side}</View>
        </ScrollView>
      )}
      {dim ? (
        <Pressable
          style={styles.night}
          onPress={() => setWokenUntil(Date.now() + WAKE_MS)}
          accessibilityRole="button"
          accessibilityLabel="Dimmed for the night. Tap to brighten for two minutes."
          testID="night-dim"
        >
          <Txt style={styles.nightTime}>{timeFormat.format(now)}</Txt>
        </Pressable>
      ) : null}
    </>,
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  loading: { padding: PAD },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: PAD },
  pairCard: { maxWidth: 520, width: "100%", gap: 12 },
  input: {
    backgroundColor: colors.cardRaised,
    color: colors.text,
    borderColor: colors.wall,
    borderWidth: 1,
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fontFamily.body,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 16 },
  titleBlock: { flex: 1, gap: 6 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  clock: { alignItems: "flex-end" },
  time: { fontFamily: fontFamily.headingBold, fontSize: 32, lineHeight: 36, color: colors.text },
  iconButton: { padding: 8, borderRadius: radii.sm, backgroundColor: colors.card },
  message: { borderWidth: 1 },
  wide: { flex: 1, flexDirection: "row", gap: PAD, padding: PAD },
  mainColumn: { flex: 1, gap: PAD },
  floorsArea: { flex: 1, alignItems: "center", justifyContent: "center" },
  sideColumn: { gap: PAD, paddingBottom: PAD },
  stacked: { padding: PAD, gap: PAD },
  floorsStacked: { alignItems: "center" },
  sideRow: { flexDirection: "row", gap: PAD, alignItems: "flex-start" },
  sideStack: { gap: PAD },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: GAP },
  floorLabel: { height: LABEL_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 4 },
  map: { borderRadius: radii.md, overflow: "hidden" },
  night: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.82)", alignItems: "center", justifyContent: "center" },
  nightTime: { fontFamily: fontFamily.heading, fontSize: 48, color: colors.muted },
});
