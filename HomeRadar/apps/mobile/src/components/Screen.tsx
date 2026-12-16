import type { ReactNode } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { colors } from "@/theme";

export interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  edges?: Edge[];
}

/** Dark page with safe-area padding, optionally scrollable. */
export function Screen({ children, scroll = true, edges = ["top"] }: ScreenProps) {
  return (
    <SafeAreaView style={styles.safe} edges={edges}>
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, styles.fill]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 16, paddingBottom: 32, width: "100%", maxWidth: 720, alignSelf: "center" },
  fill: { flex: 1 },
});
