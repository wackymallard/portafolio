import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import { useSession } from "@/session/SessionProvider";
import { colors, fontFamily, radii } from "@/theme";

/** The camera scanner is for the phone app; the web build only takes a pasted link. */
const CAN_SCAN = Platform.OS === "ios" || Platform.OS === "android";

function Scanner({ onCode, busy }: { onCode: (data: string) => void; busy: boolean }) {
  const [permission, requestPermission] = useCameraPermissions();

  if (!permission) {
    return <ActivityIndicator color={colors.accent} />;
  }
  if (!permission.granted) {
    return (
      <View style={styles.permission}>
        <Txt muted>
          HomeRadar uses the camera only to read the pairing code on the bridge's setup page. Nothing is recorded or
          saved.
        </Txt>
        {permission.canAskAgain ? (
          <Button label="Allow camera" icon="camera-outline" onPress={requestPermission} testID="allow-camera" />
        ) : (
          <Txt variant="caption">
            Camera access is turned off for HomeRadar. Turn it on in Settings, or paste the link below instead.
          </Txt>
        )}
      </View>
    );
  }
  return (
    <View style={styles.cameraFrame}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={busy ? undefined : (result: BarcodeScanningResult) => onCode(result.data)}
        accessibilityLabel="Camera view for scanning the pairing code"
      />
      <View style={styles.reticle} pointerEvents="none" />
    </View>
  );
}

export default function PairScreen() {
  const session = useSession();
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The scanner reports the same code many times a second; handle it once. A tap on Pair always counts.
  const handling = useRef(false);

  const pair = async (text: string, scanned = false) => {
    if (handling.current && scanned) return;
    handling.current = true;
    setBusy(true);
    setError(null);
    const result = await session.pairBridge(text);
    if (result.ok) {
      session.startHome();
      router.dismissTo("/map");
      return;
    }
    setError(result.error);
    setBusy(false);
    // Let the scanner try again after a moment, so one wrong code doesn't spam errors.
    setTimeout(() => {
      handling.current = false;
    }, 1500);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["bottom"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Card>
            <Txt variant="heading">1 · Open the bridge's setup page</Txt>
            <Txt muted>
              On the computer running the bridge, open http://localhost:8099 (or the HomeRadar panel in Home
              Assistant), add yourself under People, then choose “Pair a phone”.
            </Txt>
          </Card>

          {CAN_SCAN ? (
            <Card>
              <Txt variant="heading">2 · Scan the code</Txt>
              <Scanner onCode={(data) => pair(data, true)} busy={busy} />
            </Card>
          ) : null}

          <Card>
            <Txt variant="heading">{CAN_SCAN ? "Or paste the link" : "2 · Paste the link"}</Txt>
            <Txt variant="caption">The setup page shows it under the code. It starts with homeradar://pair.</Txt>
            <TextInput
              value={link}
              onChangeText={setLink}
              placeholder="homeradar://pair?…"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              multiline
              style={styles.input}
              accessibilityLabel="Pairing link"
              testID="pair-link"
            />
            <Button
              label="Pair"
              icon="link-outline"
              onPress={() => pair(link)}
              disabled={busy || link.trim().length === 0}
              testID="pair-submit"
            />
          </Card>

          {busy ? <ActivityIndicator color={colors.accent} /> : null}
          {error ? (
            <Txt color={colors.danger} accessibilityLiveRegion="polite" testID="pair-error">
              {error}
            </Txt>
          ) : null}

          <Txt variant="caption" style={styles.footnote}>
            The code holds the bridge's address and a key made for this phone only. It is saved in this phone's secure
            storage. Your Home Assistant token never leaves the bridge.
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
  permission: { gap: 12 },
  cameraFrame: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: radii.md,
    overflow: "hidden",
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  reticle: {
    width: "62%",
    aspectRatio: 1,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.accent,
  },
  input: {
    minHeight: 88,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.wall,
    backgroundColor: colors.background,
    color: colors.text,
    padding: 12,
    fontFamily: fontFamily.body,
    fontSize: 14,
    textAlignVertical: "top",
  },
  footnote: { textAlign: "center", paddingHorizontal: 8 },
});
