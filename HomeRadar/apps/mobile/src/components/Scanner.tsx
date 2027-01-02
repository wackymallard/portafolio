import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { ActivityIndicator, Platform, StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Txt } from "@/components/Txt";
import { colors, radii } from "@/theme";

/** The camera scanner is for the phone app; the web build only takes a pasted link. */
export const CAN_SCAN = Platform.OS === "ios" || Platform.OS === "android";

/** The camera, reading QR codes. It reports the same code many times a second. */
export function Scanner({ onCode, busy = false, of }: { onCode: (data: string) => void; busy?: boolean; /** What the code is on, e.g. "the bridge". */ of: string }) {
  const [permission, requestPermission] = useCameraPermissions();

  if (!permission) {
    return <ActivityIndicator color={colors.accent} />;
  }
  if (!permission.granted) {
    return (
      <View style={styles.stack}>
        <Txt muted>
          HomeRadar uses the camera only to read the code on {of}. Nothing is recorded or saved.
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
        accessibilityLabel={`Camera view for scanning the code on ${of}`}
      />
      <View style={styles.reticle} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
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
});
