import { Platform, StyleSheet, Text, type TextProps } from "react-native";
import { colors, fontFamily } from "@/theme";

/** System monospace font: Menlo on iOS, the platform's on Android, a CSS stack on the web. */
const MONO = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
});

type Variant = "display" | "title" | "heading" | "body" | "label" | "caption" | "mono";

export interface TxtProps extends TextProps {
  variant?: Variant;
  muted?: boolean;
  color?: string;
}

export function Txt({ variant = "body", muted, color, style, ...rest }: TxtProps) {
  return (
    <Text
      {...rest}
      style={[styles[variant], muted && styles.muted, color ? { color } : null, style]}
      accessibilityRole={variant === "display" || variant === "title" ? "header" : rest.accessibilityRole}
    />
  );
}

const styles = StyleSheet.create({
  display: { fontFamily: fontFamily.headingBold, fontSize: 34, lineHeight: 40, color: colors.text },
  title: { fontFamily: fontFamily.heading, fontSize: 24, lineHeight: 30, color: colors.text },
  heading: { fontFamily: fontFamily.heading, fontSize: 17, lineHeight: 22, color: colors.text },
  body: { fontFamily: fontFamily.body, fontSize: 15, lineHeight: 21, color: colors.text },
  label: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, lineHeight: 18, color: colors.text },
  caption: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 16, color: colors.muted },
  mono: { fontFamily: MONO, fontSize: 12, lineHeight: 16, color: colors.muted },
  muted: { color: colors.muted },
});
