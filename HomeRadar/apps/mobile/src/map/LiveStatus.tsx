import type { BridgeState, ConnectionStatus } from "@homeradar/core";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import type { DataSource } from "@/session/SessionProvider";
import { colors, radii } from "@/theme";

export interface StatusView {
  label: string;
  color: string;
  /** Shown under the header when something needs the user. */
  message?: string;
  pairAgain?: boolean;
}

/** What the map's status chip says, from where the data comes from and how that is going. */
export function describeStatus(
  source: DataSource | null,
  status: ConnectionStatus,
  bridge: BridgeState | null,
): StatusView {
  if (source === "demo") return { label: "Demo", color: colors.accent };
  if (source !== "bridge") return { label: "Simulated movement", color: colors.muted };

  if (bridge?.errorCode === "unpaired") {
    return { label: "Not paired", color: colors.danger, message: bridge.error ?? undefined, pairAgain: true };
  }
  if (bridge?.errorCode === "protocol") {
    return { label: "Update needed", color: colors.danger, message: bridge.error ?? undefined };
  }
  if (status === "error") {
    return {
      label: "Bridge offline",
      color: colors.warn,
      message: `${bridge?.error ?? "Can't reach the bridge."} Trying again in the background.`,
    };
  }
  if (status !== "live") return { label: "Connecting…", color: colors.muted };

  const live = bridge?.live;
  if (!live) return { label: "Connected", color: colors.muted };
  switch (live.ha) {
    case "connected":
      // Through the relay when away from home (remote access).
      return { label: bridge?.route === "relay" ? "Live · remote" : "Live", color: colors.ok };
    case "connecting":
      return { label: "Home Assistant connecting", color: colors.warn, message: live.haMessage };
    case "not_configured":
      return {
        label: "Home Assistant not set up",
        color: colors.warn,
        message: live.haMessage ?? "Add HA_URL and HA_TOKEN to the bridge's .env file, then restart the bridge.",
      };
    case "auth_failed":
      return {
        label: "Token rejected",
        color: colors.danger,
        message: live.haMessage ?? "Home Assistant rejected the bridge's token. Create a new long-lived token.",
      };
    case "error":
      return {
        label: "Home Assistant offline",
        color: colors.warn,
        message: live.haMessage ?? "The bridge can't reach Home Assistant. It keeps trying.",
      };
  }
}

export function StatusChip({ view }: { view: StatusView }) {
  return (
    <View
      style={[styles.chip, { borderColor: view.color }]}
      accessible
      accessibilityLabel={`Status: ${view.label}`}
      testID="status-chip"
    >
      {view.color === colors.ok ? <View style={[styles.dot, { backgroundColor: view.color }]} /> : null}
      <Txt variant="caption" color={view.color === colors.muted ? colors.muted : view.color}>
        {view.label}
      </Txt>
    </View>
  );
}

export function StatusMessage({ view }: { view: StatusView }) {
  if (!view.message && !view.pairAgain) return null;
  return (
    <Card style={[styles.message, { borderColor: view.color }]}>
      {view.message ? <Txt accessibilityLiveRegion="polite">{view.message}</Txt> : null}
      {view.pairAgain ? (
        <Button label="Pair again" icon="qr-code-outline" compact onPress={() => router.push("/pair")} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  message: { borderWidth: 1, gap: 10 },
});
