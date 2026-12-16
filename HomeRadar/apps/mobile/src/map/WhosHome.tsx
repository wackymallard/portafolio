import {
  colors,
  findFloor,
  findRoom,
  formatMotion,
  formatSource,
  type HomeConfig,
  type Snapshot,
  type Track,
} from "@homeradar/core";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Text as SvgText } from "react-native-svg";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";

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

export function buildRows(config: HomeConfig, snapshot: Snapshot | null, currentFloorId: string): Row[] {
  const now = snapshot?.ts ?? Date.now();
  const tracks = snapshot?.tracks ?? [];
  const rows: Row[] = config.people.map((person) => {
    const track = tracks.find((t) => t.personId === person.id);
    return {
      key: person.id,
      name: person.name,
      color: person.color,
      initial: person.initial,
      unknown: false,
      place: track ? placeOf(config, track, currentFloorId) : "Not detected",
      source: track ? formatSource(track.source) : "No data yet",
      status: track ? formatMotion(track.motion, now) : "",
    };
  });
  for (const track of tracks.filter((t) => t.personId === null)) {
    rows.push({
      key: track.id,
      name: "Unknown person",
      color: colors.unknown,
      initial: "?",
      unknown: true,
      place: placeOf(config, track, currentFloorId),
      source: formatSource(track.source),
      status: formatMotion(track.motion, now),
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
}: {
  config: HomeConfig;
  snapshot: Snapshot | null;
  currentFloorId: string;
}) {
  const rows = buildRows(config, snapshot, currentFloorId);
  return (
    <Card>
      <Txt variant="heading">Who's home</Txt>
      {rows.map((row, index) => (
        <View
          key={row.key}
          style={[styles.row, index > 0 && styles.divider]}
          accessible
          accessibilityLabel={`${row.name}, ${row.place}, ${row.source}${row.status ? `, ${row.status}` : ""}`}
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
