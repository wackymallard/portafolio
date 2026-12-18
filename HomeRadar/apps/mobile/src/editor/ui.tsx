import { PlanEditError, type Floor, type UnitSystem } from "@homeradar/core";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Txt } from "@/components/Txt";
import { colors, fontFamily, radii } from "@/theme";

export type EditorStep = "scale" | "size" | "rooms" | "radars";

/** What every step of the editor gets from the screen. */
export interface StepContext {
  floor: Floor;
  units: UnitSystem;
  canvas: { width: number; height: number };
  darken: boolean;
  tabs: ReactNode;
  save(next: Floor): Promise<void>;
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof PlanEditError ? error.message : fallback;
}

/** The canvas on top, the step's controls scrolling underneath. */
export function EditorLayout({
  canvas,
  tabs,
  error,
  children,
}: {
  canvas: ReactNode;
  tabs: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.canvasArea}>{canvas}</View>
      <ScrollView contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
        {tabs}
        {error ? (
          <Txt color={colors.danger} accessibilityLiveRegion="polite" testID="editor-error">
            {error}
          </Txt>
        ) : null}
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function StepTabs({
  steps,
  current,
  onChange,
}: {
  steps: Array<{ id: EditorStep; label: string; disabled?: boolean }>;
  current: EditorStep;
  onChange(step: EditorStep): void;
}) {
  return (
    <View style={styles.steps} accessibilityRole="tablist">
      {steps.map((s, i) => {
        const selected = s.id === current;
        return (
          <Pressable
            key={s.id}
            onPress={() => !s.disabled && onChange(s.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected, disabled: Boolean(s.disabled) }}
            style={[styles.stepTab, selected && styles.stepSelected, s.disabled && styles.stepDisabled]}
            testID={`step-${s.id}`}
          >
            <Txt variant="label" color={selected ? colors.text : colors.muted}>
              {i + 1} · {s.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A small pill button: room name suggestions, Home Assistant areas, tools. */
export function Chip({
  label,
  selected,
  onPress,
  role = "button",
  testID,
}: {
  label: string;
  selected?: boolean;
  onPress(): void;
  role?: "button" | "radio";
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
      accessibilityRole={role}
      accessibilityState={role === "radio" ? { checked: Boolean(selected) } : undefined}
      testID={testID}
    >
      <Txt variant="caption" color={selected ? colors.accent : colors.text}>
        {label}
      </Txt>
    </Pressable>
  );
}

export const editorStyles = StyleSheet.create({
  input: {
    minHeight: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.wall,
    backgroundColor: colors.background,
    color: colors.text,
    paddingHorizontal: 12,
    fontFamily: fontFamily.body,
    fontSize: 16,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  fieldRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  fieldLabel: { width: 52 },
  listRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 40, gap: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.wall },
  block: { gap: 6 },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  canvasArea: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  controls: { padding: 16, gap: 12, width: "100%", maxWidth: 720, alignSelf: "center" },
  steps: { flexDirection: "row", backgroundColor: colors.card, borderRadius: radii.md, padding: 4, gap: 4 },
  stepTab: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radii.sm },
  stepSelected: { backgroundColor: colors.cardRaised },
  stepDisabled: { opacity: 0.5 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 32,
    justifyContent: "center",
    borderRadius: radii.pill,
    backgroundColor: colors.cardRaised,
    borderWidth: 1,
    borderColor: colors.wall,
  },
  chipSelected: { borderColor: colors.accent },
});
