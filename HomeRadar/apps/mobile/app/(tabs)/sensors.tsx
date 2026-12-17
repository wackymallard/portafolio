import { floorsTopDown, formatDuration, formatMetres, type BridgeRadar, type HaArea, type RadarFrame } from "@homeradar/core";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

function facing(deg: number): string {
  const names = ["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"];
  const index = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return `${Math.round(deg)}° (${names[index]} on the plan)`;
}

function ago(ms: number): string {
  if (ms < 1_000) return "just now";
  if (ms < 60_000) return `${Math.round(ms / 1_000)} s ago`;
  return `${formatDuration(ms)} ago`;
}

const mm = (value: number) => `${Math.round(value).toLocaleString("en-US")} mm`;

/** One radar as the bridge reads it from Home Assistant: raw LD2450 targets, before any placement on the plan. */
function RadarRow({
  radar,
  frame,
  areas,
  now,
  first,
}: {
  radar: BridgeRadar;
  frame: RadarFrame | undefined;
  areas: HaArea[];
  now: number;
  first: boolean;
}) {
  const area = areas.find((a) => a.id === radar.areaId);
  let reading: string;
  if (!frame) reading = "Waiting for data…";
  else if (!frame.available) reading = "Offline (Home Assistant says unavailable)";
  else if (frame.targets.length === 0) reading = "No one detected";
  else reading = frame.targets.map((t) => `Target ${t.index}: x ${mm(t.x)}, y ${mm(t.y)}`).join("\n");

  return (
    <View style={[styles.row, !first && styles.divider]} testID={`radar-${radar.id}`}>
      <Txt variant="label">{radar.name}</Txt>
      <Txt variant="mono" selectable>
        {radar.id}_target_1_x / _y
      </Txt>
      <Txt variant="caption">{area ? `Area: ${area.name}` : "No area set on this device in Home Assistant"}</Txt>
      <Txt
        variant="mono"
        color={frame?.available === false ? colors.warn : colors.text}
        testID={`radar-reading-${radar.id}`}
      >
        {reading}
      </Txt>
      {frame?.updatedAt ? <Txt variant="caption">Updated {ago(Math.max(0, now - frame.updatedAt))}</Txt> : null}
    </View>
  );
}

export default function SensorsScreen() {
  const { config, mode, source, bridge } = useSession();
  if (!config) return null;
  const floors = floorsTopDown(config).filter((f) => f.sensors.length > 0);
  const radars = bridge?.home?.radars ?? [];
  const frames = new Map((bridge?.live?.radars ?? []).map((f) => [f.id, f]));
  const areas = bridge?.home?.areas ?? [];
  const now = bridge?.live?.ts ?? Date.now();

  return (
    <Screen>
      <Txt variant="title">Sensors</Txt>

      {source === "bridge" ? (
        <Card>
          <Txt variant="heading">Radars in Home Assistant</Txt>
          {radars.length === 0 ? (
            <Txt muted>
              {bridge?.home
                ? "The bridge found no radars. It looks for sensors named like sensor.kitchen_radar_target_1_x and _y (ESPHome's LD2450 component)."
                : "Waiting for the bridge…"}
            </Txt>
          ) : (
            radars.map((radar, index) => (
              <RadarRow
                key={radar.id}
                radar={radar}
                frame={frames.get(radar.id)}
                areas={areas}
                now={now}
                first={index === 0}
              />
            ))
          )}
          {radars.length > 0 ? (
            <Txt variant="caption">
              Positions are in millimetres from the sensor, as the radar reports them. They go on the map once you place
              each radar on your plan (next update).
            </Txt>
          ) : null}
        </Card>
      ) : null}

      {floors.length === 0 ? (
        source === "bridge" ? null : (
          <EmptyState
            icon="radio-outline"
            title="No radars placed yet"
            body="Soon you'll place each LD2450 radar on your plan, with where it sits and which way it faces. HomeRadar uses that to turn its readings into positions on the map."
          >
            {mode === "home" ? (
              <Button label="Edit floor plans" kind="secondary" icon="create-outline" onPress={() => router.push("/plan")} />
            ) : null}
          </EmptyState>
        )
      ) : (
        floors.map((floor) => (
          <Card key={floor.id}>
            <Txt variant="heading">{floor.name}</Txt>
            {floor.sensors.map((sensor, index) => {
              const room = floor.rooms.find((r) => r.id === sensor.roomId);
              return (
                <View key={sensor.id} style={[styles.row, index > 0 && styles.divider]}>
                  <Txt variant="label">{room?.name ?? sensor.roomId}</Txt>
                  <Txt variant="mono" selectable>
                    {sensor.entityPrefix}_target_1_x / _y
                  </Txt>
                  <Txt variant="caption">
                    At {formatMetres(sensor.pose.x)}, {formatMetres(sensor.pose.y)} · facing {facing(sensor.pose.rotationDeg)} ·
                    range {formatMetres(sensor.rangeMm, 0)}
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
});
