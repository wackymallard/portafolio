import { floorsTopDown, formatMetres } from "@homeradar/core";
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

export default function SensorsScreen() {
  const { config, mode } = useSession();
  if (!config) return null;
  const floors = floorsTopDown(config).filter((f) => f.sensors.length > 0);

  return (
    <Screen>
      <Txt variant="title">Sensors</Txt>
      {floors.length === 0 ? (
        <EmptyState
          icon="radio-outline"
          title="No radars placed yet"
          body="Soon you'll place each LD2450 radar on your plan, with where it sits and which way it faces. HomeRadar uses that to turn its readings into positions on the map."
        >
          {mode === "home" ? (
            <Button label="Edit floor plans" kind="secondary" icon="create-outline" onPress={() => router.push("/plan")} />
          ) : null}
        </EmptyState>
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
