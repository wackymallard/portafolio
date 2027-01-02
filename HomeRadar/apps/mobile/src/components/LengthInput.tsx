import { parseFeetInches, parseLength, toFeetInches, type UnitSystem } from "@homeradar/core";
import { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { colors, fontFamily, radii } from "@/theme";
import { Txt } from "./Txt";

export interface LengthInputProps {
  units: UnitSystem;
  /** Starting value; change `key` to reset the boxes. */
  initialMm?: number | null;
  /** Millimetres, or NaN while the boxes don't hold a length. */
  onChangeMm(mm: number): void;
  /** What is being measured, for screen readers ("Wall length"). */
  label: string;
  onSubmit?(): void;
  testID?: string;
}

function initialText(mm: number | null | undefined, units: UnitSystem): { a: string; b: string } {
  if (mm == null || !Number.isFinite(mm) || mm <= 0) return { a: "", b: "" };
  if (units === "metric") return { a: String(Math.round(mm / 10) / 100), b: "" };
  const { feet, inches } = toFeetInches(mm);
  return { a: String(feet), b: inches ? String(inches) : "" };
}

/**
 * A length typed as feet + inches (two boxes) or metres. The metres box also
 * takes things like 360 cm; the feet box takes 12' 4" typed in one go.
 */
export function LengthInput({ units, initialMm, onChangeMm, label, onSubmit, testID }: LengthInputProps) {
  const [text, setText] = useState(() => initialText(initialMm, units));

  useEffect(() => {
    setText(initialText(initialMm, units));
    // Only when the unit system changes; the parent resets with `key` otherwise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [units]);

  const update = (next: { a: string; b: string }) => {
    setText(next);
    if (units === "metric") {
      onChangeMm(parseLength(next.a, "metric"));
    } else if (/['"a-z]/i.test(next.a) && !next.b.trim()) {
      // Typed in one box: 12' 4", 12 ft 4 in, 3.6 m…
      onChangeMm(parseLength(next.a, "imperial"));
    } else {
      onChangeMm(parseFeetInches(next.a, next.b));
    }
  };

  if (units === "metric") {
    return (
      <View style={styles.row}>
        <TextInput
          value={text.a}
          onChangeText={(a) => update({ a, b: "" })}
          placeholder="0.0"
          placeholderTextColor={colors.muted}
          keyboardType="decimal-pad"
          style={[styles.input, styles.wide]}
          accessibilityLabel={`${label} in metres`}
          returnKeyType="done"
          onSubmitEditing={onSubmit}
          testID={testID}
        />
        <Txt muted>m</Txt>
      </View>
    );
  }

  return (
    <View style={styles.row}>
      <TextInput
        value={text.a}
        onChangeText={(a) => update({ ...text, a })}
        placeholder="0"
        placeholderTextColor={colors.muted}
        keyboardType="numbers-and-punctuation"
        style={[styles.input, styles.feet]}
        accessibilityLabel={`${label}, feet`}
        returnKeyType="next"
        onSubmitEditing={onSubmit}
        testID={testID ? `${testID}-ft` : undefined}
      />
      <Txt muted>ft</Txt>
      <TextInput
        value={text.b}
        onChangeText={(b) => update({ ...text, b })}
        placeholder="0"
        placeholderTextColor={colors.muted}
        keyboardType="decimal-pad"
        style={[styles.input, styles.inches]}
        accessibilityLabel={`${label}, inches`}
        returnKeyType="done"
        onSubmitEditing={onSubmit}
        testID={testID ? `${testID}-in` : undefined}
      />
      <Txt muted>in</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  input: {
    minHeight: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.wall,
    backgroundColor: colors.background,
    color: colors.text,
    paddingHorizontal: 10,
    fontFamily: fontFamily.body,
    fontSize: 16,
  },
  wide: { width: 96 },
  feet: { width: 64 },
  inches: { width: 52 },
});
