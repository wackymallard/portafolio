import {
  colors,
  describeUnplaced,
  findFloor,
  findRoom,
  formatStatus,
  formatTrackSource,
  type HomeConfig,
  type PersonPlacement,
  type Snapshot,
  type Track,
} from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";

/** What a dot nobody's phone accounts for is called: a visitor, someone without their phone, or the dog. */
export const UNKNOWN_NAME = "Person or pet";

interface Row {
  key: string;
  name: string;
  color: string;
  initial: string;
  unknown: boolean;
  place: string;
  source: string;
  status: string;
}

function placeOf(config: HomeConfig, track: Track, currentFloorId: string): string {
  const floor = findFloor(config, track.floorId);
  const room = floor ? findRoom(floor, track.roomId) : undefined;
  const roomName = room?.name ?? "Between rooms";
  return floor && floor.id !== currentFloorId ? `${roomName} · ${floor.name}` : roomName;
}

/**
 * One row per person, then one per unknown person. With `placements` (live
 * from the bridge), people who aren't on the map say why.
 */
export function buildRows(
  config: HomeConfig,
  snapshot: Snapshot | null,
  currentFloorId: string,
  placements?: Map<string, PersonPlacement>,
): Row[] {
  const now = snapshot?.ts ?? Date.now();
  const tracks = snapshot?.tracks ?? [];
  const rows: Row[] = config.people.map((person) => {
    const track = tracks.find((t) => t.personId === person.id);
    const unplaced = placements ? describeUnplaced(placements.get(person.id)) : "Not detected";
    return {
      key: person.id,
      name: person.name,
      color: person.color,
      initial: person.initial,
      unknown: false,
      place: track ? placeOf(config, track, currentFloorId) : unplaced,
      source: track ? formatTrackSource(track) : placements ? "Phone" : "No data yet",
      status: track ? formatStatus(track, now) : "",
    };
  });
  for (const track of tracks.filter((t) => t.personId === null)) {
    rows.push({
      key: track.id,
      name: UNKNOWN_NAME,
      color: colors.unknown,
      initial: "?",
      unknown: true,
      place: placeOf(config, track, currentFloorId),
      source: formatTrackSource(track),
      status: formatStatus(track, now),
    });
  }
  return rows;
}

function Avatar({ row }: { row: Row }) {
  return (
    <Svg width={36} height={36} viewBox="-18 -18 36 36" accessibilityElementsHidden importantForAccessibility="no">
      <Circle
        r={15}
        fill={row.unknown ? colors.background : row.color}
        stroke={row.unknown ? colors.unknown : "none"}
        strokeWidth={1.8}
        strokeDasharray={row.unknown ? "4 3" : undefined}
      />
      <SvgText
        y={5}
        fontSize={14}
        fontFamily={fontFamily.bodySemiBold}
        fill={row.unknown ? colors.unknown : colors.onPerson}
        textAnchor="middle"
      >
        {row.initial}
      </SvgText>
    </Svg>
  );
}

export function WhosHome({
  config,
  snapshot,
  currentFloorId,
  placements,
  stale,
}: {
  config: HomeConfig;
  snapshot: Snapshot | null;
  currentFloorId: string;
  placements?: Map<string, PersonPlacement>;
  /** The data stopped updating: say so instead of how long someone has been somewhere. */
  stale?: boolean;
}) {
  const rows = buildRows(config, snapshot, currentFloorId, placements).map((row) => {
    if (!stale || row.unknown) return row;
    // Nothing known at all (e.g. after unpairing): say that, not "last known".
    if (row.place === "Waiting for the bridge") return { ...row, place: "No live data", source: "Not connected", status: "" };
    return { ...row, status: "Last known" };
  });
  return (
    <Card>
      <Txt variant="heading">Who's home</Txt>
      {rows.length === 0 ? (
        <Txt muted>
          No people yet. Add them, each with their phone, on the bridge's setup page or under Set up on the start screen.
        </Txt>
      ) : null}
      {rows.map((row, index) => (
        <View
          key={row.key}
          style={[styles.row, index > 0 && styles.divider]}
          accessible
          accessibilityLabel={`${row.name}, ${row.place}, ${row.source}${row.status ? `, ${row.status}` : ""}`}
          testID={`who-${row.key}`}
        >
          <Avatar row={row} />
          <View style={styles.middle}>
            <Txt variant="label" numberOfLines={1}>
              {row.name}
            </Txt>
            <Txt variant="caption" numberOfLines={1}>
              {row.place} · {row.source}
            </Txt>
          </View>
          {row.status ? (
            <Txt variant="caption" style={styles.status} color={row.status === "Walking" ? colors.text : colors.muted}>
              {row.status}
            </Txt>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 4 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.wall, paddingTop: 12 },
  middle: { flex: 1, gap: 2 },
  status: { textAlign: "right", maxWidth: 120 },
});
