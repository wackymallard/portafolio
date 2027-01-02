import {
  findPlacedRadar,
  floorsTopDown,
  formatDuration,
  formatLength,
  type BridgeRadar,
  type Floor,
  type HaArea,
  type RadarFrame,
  type UnitSystem,
} from "@homeradar/core";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { facingText } from "@/editor/RadarsStep";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

function ago(ms: number): string {
  if (ms < 1_000) return "just now";
  if (ms < 60_000) return `${Math.round(ms / 1_000)} s ago`;
  return `${formatDuration(ms)} ago`;
}

const mm = (value: number) => `${Math.round(value).toLocaleString("en-US")} mm`;

/** The floor to open for placing a radar: one with a room named like its area, else the main floor. */
function floorForRadar(radar: BridgeRadar, floors: Floor[], areas: HaArea[]): Floor | undefined {
  const withRooms = floors.filter((f) => f.rooms.length > 0);
  const area = areas.find((a) => a.id === radar.areaId);
  const byArea = area
    ? withRooms.find((f) => f.rooms.some((r) => r.haAreaId === area.id || r.name.trim().toLowerCase() === area.name.trim().toLowerCase()))
    : undefined;
  return byArea ?? withRooms.find((f) => f.level === 0) ?? withRooms[0];
}

/** One radar as the bridge reads it from Home Assistant, and where it is on the plan. */
function RadarRow({
  radar,
  frame,
  areas,
  floors,
  units,
  now,
  first,
}: {
  radar: BridgeRadar;
  frame: RadarFrame | undefined;
  areas: HaArea[];
  floors: Floor[];
  units: UnitSystem;
  now: number;
  first: boolean;
}) {
  const area = areas.find((a) => a.id === radar.areaId);
  let reading: string;
  if (!frame) reading = "Waiting for data…";
  else if (!frame.available) reading = "Offline";
  else if (frame.targets.length === 0) reading = "No one detected";
  else reading = frame.targets.map((t) => `Target ${t.index}: x ${mm(t.x)}, y ${mm(t.y)}`).join("\n");

  const placed = findPlacedRadar(floors, radar.id);
  const target = placed?.floor ?? floorForRadar(radar, floors, areas);
  const room = placed ? placed.floor.rooms.find((r) => r.id === placed.sensor.roomId) : undefined;
  const open = () => {
    if (!target) return router.push("/plan");
    router.push({ pathname: "/plan/[floorId]", params: { floorId: target.id, step: "radars", radar: radar.id } });
  };

  return (
    <View style={[styles.row, !first && styles.divider]} testID={`radar-${radar.id}`}>
      <Txt variant="label">{radar.name}</Txt>
      <Txt variant="mono" selectable>
        {radar.id}_target_1_xy (or _x / _y)
      </Txt>
      <Txt variant="caption">{area ? `Area: ${area.name}` : "No area set for this radar"}</Txt>
      <Txt
        variant="mono"
        color={frame?.available === false ? colors.warn : colors.text}
        testID={`radar-reading-${radar.id}`}
      >
        {reading}
      </Txt>
      {frame?.updatedAt ? <Txt variant="caption">Updated {ago(Math.max(0, now - frame.updatedAt))}</Txt> : null}
      <Txt variant="caption" color={placed ? colors.text : colors.muted} testID={`radar-placed-${radar.id}`}>
        {placed
          ? `On the plan: ${placed.floor.name} floor, ${room?.name ?? "a room"}, ${formatLength(placed.sensor.pose.x, units, { compact: true })} from the left and ${formatLength(placed.sensor.pose.y, units, { compact: true })} from the top, facing ${facingText(placed.sensor.pose.rotationDeg)}.`
          : target
            ? "Not on the plan yet."
            : "Not on the plan yet. Draw your rooms first."}
      </Txt>
      <View style={styles.actions}>
        <Button
          label={placed ? "Move on plan" : target ? "Place on plan" : "Draw rooms"}
          icon={placed ? "move-outline" : "locate-outline"}
          kind="secondary"
          compact
          onPress={open}
          testID={`place-${radar.id}`}
        />
      </View>
    </View>
  );
}

export default function SensorsScreen() {
  const { config, mode, source, bridge, direct, homeFloors, units } = useSession();
  if (!config) return null;
  const placedFloors = floorsTopDown(config).filter((f) => f.sensors.length > 0);
  const radars = bridge?.home?.radars ?? [];
  const frames = new Map((bridge?.live?.radars ?? []).map((f) => [f.id, f]));
  const areas = bridge?.home?.areas ?? [];
  const now = bridge?.live?.ts ?? Date.now();

  return (
    <Screen>
      <Txt variant="title">Sensors</Txt>

      {source === "bridge" ? (
        <Card>
          <Txt variant="heading">{direct ? "Radars" : "Radars in Home Assistant"}</Txt>
          {radars.length === 0 ? (
            <Txt muted>
              {bridge?.home
                ? direct
                  ? "No room boxes yet. Add them under Set up, on the start screen."
                  : "The bridge found no radars. It looks for sensors named like sensor.kitchen_radar_target_1_xy (or _target_1_x and _y), from ESPHome's LD2450 component. The README's guide (steps 4–7) shows how to build a room box."
                : "Waiting for the bridge…"}
            </Txt>
          ) : (
            radars.map((radar, index) => (
              <RadarRow
                key={radar.id}
                radar={radar}
                frame={frames.get(radar.id)}
                areas={areas}
                floors={homeFloors}
                units={units}
                now={now}
                first={index === 0}
              />
            ))
          )}
          {radars.length > 0 ? (
            <Txt variant="caption">
              Readings are millimetres from the sensor, as the radar reports them. Once a radar is on your plan, what it
              sees shows on the map as amber dots.
            </Txt>
          ) : null}
        </Card>
      ) : null}

      {source === "bridge" ? null : placedFloors.length === 0 ? (
        <EmptyState
          icon="radio-outline"
          title="No radars yet"
          body="Pair the HomeRadar Bridge to see your radars, then place each one on your plan: where it sits and which way it faces."
        >
          {mode === "home" ? (
            <Button label="Pair with bridge" kind="secondary" icon="qr-code-outline" onPress={() => router.push("/pair")} />
          ) : null}
        </EmptyState>
      ) : (
        placedFloors.map((floor) => (
          <Card key={floor.id}>
            <Txt variant="heading">{floor.name}</Txt>
            {floor.sensors.map((sensor, index) => {
              const room = floor.rooms.find((r) => r.id === sensor.roomId);
              return (
                <View key={sensor.id} style={[styles.row, index > 0 && styles.divider]}>
                  <Txt variant="label">{room?.name ?? sensor.roomId}</Txt>
                  <Txt variant="mono" selectable>
                    {sensor.entityPrefix}_target_1_xy (or _x / _y)
                  </Txt>
                  <Txt variant="caption">
                    Facing {facingText(sensor.pose.rotationDeg)} · range {formatLength(sensor.rangeMm, units, { round: "foot" })}
                  </Txt>
                </View>
              );
            })}
          </Card>
        ))
      )}
      {mode === "demo" ? (
        <Txt variant="caption">The sample house has no radar in its bathroom, on purpose.</Txt>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { gap: 2 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.wall, paddingTop: 12 },
  actions: { flexDirection: "row", marginTop: 6 },
});
