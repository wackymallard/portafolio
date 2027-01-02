import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps, ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@/theme";
import { Card } from "./Card";
import { Txt } from "./Txt";

export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: ComponentProps<typeof Ionicons>["name"];
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <Card style={styles.card}>
      <Ionicons name={icon} size={28} color={colors.muted} />
      <Txt variant="heading" style={styles.center}>
        {title}
      </Txt>
      <Txt muted style={styles.center}>
        {body}
      </Txt>
      {children ? <View style={styles.actions}>{children}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: "center", paddingVertical: 28 },
  center: { textAlign: "center" },
  actions: { alignSelf: "stretch", gap: 8, marginTop: 4 },
});
