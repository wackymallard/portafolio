import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors, fontFamily, radii } from "@/theme";
import { Txt } from "./Txt";

type Kind = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  kind?: Kind;
  icon?: ComponentProps<typeof Ionicons>["name"];
  disabled?: boolean;
  compact?: boolean;
  accessibilityHint?: string;
  testID?: string;
}

export function Button({ label, onPress, kind = "primary", icon, disabled, compact, accessibilityHint, testID }: ButtonProps) {
  const fg = kind === "primary" ? colors.onPerson : kind === "danger" ? colors.danger : colors.text;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [
        styles.base,
        compact && styles.compact,
        styles[kind],
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View style={styles.row}>
        {icon ? <Ionicons name={icon} size={compact ? 16 : 18} color={fg} /> : null}
        <Txt variant="label" style={[styles.label, compact && styles.compactLabel, { color: fg }]}>
          {label}
        </Txt>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: radii.md,
    alignItems: "center",
    justifyContent: "center",
  },
  compact: { minHeight: 36, paddingHorizontal: 12, borderRadius: radii.sm },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 15 },
  compactLabel: { fontSize: 13 },
  primary: { backgroundColor: colors.accent },
  secondary: { backgroundColor: colors.cardRaised, borderWidth: 1, borderColor: colors.wall },
  ghost: { backgroundColor: "transparent" },
  danger: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.danger },
  pressed: { opacity: 0.8 },
  disabled: { opacity: 0.45 },
});
