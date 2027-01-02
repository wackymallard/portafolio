import {
  DEFAULT_BRIDGE_PORT as BRIDGE_PORT,
  PROTOCOL_VERSION,
  PairRequestError,
  formatPairingCode,
  isSetupLink,
  pairRequestMessage,
  parseSetupLink,
  requestPairing,
  type PairRequest,
} from "@homeradar/core";
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from "expo-camera";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import {
  browseBridges,
  isDiscoveryAvailable,
  parseBridgeAddress,
  type DiscoveryProblem,
  type FoundBridge,
} from "@/bridge/discovery";
import { randomBytes } from "@/bridge/random";
import { useSession, type PairResult } from "@/session/SessionProvider";
import { colors, fontFamily, radii } from "@/theme";

/** The camera scanner is for the phone app; the web build only takes a pasted link. */
const CAN_SCAN = Platform.OS === "ios" || Platform.OS === "android";

/** How long to look before suggesting what might be wrong. */
const LOOKING_HINT_MS = 8_000;

/** What this device is called in the setup page's request (never the person's own device name). */
function deviceLabel(): string {
  if (Platform.OS === "ios") return Platform.isPad ? "iPad" : "iPhone";
  if (Platform.OS === "android") return "Android phone";
  return "Browser";
}

type Target = { name: string; host: string; port: number };
type Asking = { target: Target; code: string | null };

function Scanner({ onCode, busy }: { onCode: (data: string) => void; busy: boolean }) {
  const [permission, requestPermission] = useCameraPermissions();

  if (!permission) {
    return <ActivityIndicator color={colors.accent} />;
  }
  if (!permission.granted) {
    return (
      <View style={styles.stack}>
        <Txt muted>
          HomeRadar uses the camera only to read the bridge's code. Nothing is recorded or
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

function FoundList({ onPick }: { onPick: (bridge: FoundBridge) => void }) {
  const [bridges, setBridges] = useState<FoundBridge[]>([]);
  const [problem, setProblem] = useState<DiscoveryProblem | null>(null);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const stop = browseBridges(
      (found) => {
        setBridges(found);
        if (found.length > 0) setProblem(null);
      },
      setProblem,
    );
    const timer = setTimeout(() => setSlow(true), LOOKING_HINT_MS);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  if (problem?.code === "denied") {
    return (
      <View style={styles.stack}>
        <Txt muted>
          HomeRadar can't see your Wi-Fi: Local Network access is off. Turn it on in Settings › Privacy & Security ›
          Local Network, then come back.
        </Txt>
        <Button label="Open Settings" icon="settings-outline" kind="secondary" onPress={() => void Linking.openSettings()} />
      </View>
    );
  }

  return (
    <View style={styles.stack} testID="found-bridges">
      {bridges.map((bridge) => (
        <Pressable
          key={`${bridge.bridgeId}-${bridge.host}`}
          onPress={() => onPick(bridge)}
          style={({ pressed }) => [styles.bridgeRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Pair with ${bridge.name} at ${bridge.host}`}
        >
          <Ionicons name="hardware-chip-outline" size={22} color={colors.accent} />
          <View style={styles.flex}>
            <Txt variant="label">{bridge.name}</Txt>
            <Txt variant="caption">
              {bridge.host}
              {bridge.port === BRIDGE_PORT ? "" : `:${bridge.port}`}
              {bridge.canApprove ? "" : " · needs a newer bridge, or the QR code"}
            </Txt>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>
      ))}
      {bridges.length === 0 ? (
        <View style={styles.looking}>
          <ActivityIndicator color={colors.accent} />
          <Txt muted style={styles.flex}>
            {slow
              ? "Still looking. Is the bridge running, and is this phone on the same Wi-Fi as it? You can also type its address below."
              : "Looking for bridges on your Wi-Fi…"}
          </Txt>
        </View>
      ) : null}
      {problem?.code === "failed" ? <Txt variant="caption">{problem.message}</Txt> : null}
    </View>
  );
}

export default function PairScreen() {
  const session = useSession();
  const [address, setAddress] = useState("");
  // A setup code opened from outside the app (the phone's own camera) waits here for a tap.
  const { code: opened } = useLocalSearchParams<{ code?: string }>();
  const [link, setLink] = useState(typeof opened === "string" ? opened : "");
  const [showQr, setShowQr] = useState(link !== "");
  const [asking, setAsking] = useState<Asking | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef<PairRequest | null>(null);
  // The scanner reports the same code many times a second; handle it once. A tap on Pair always counts.
  const handling = useRef(false);

  useEffect(() => () => request.current?.cancel(), []);

  const finish = () => {
    session.startHome();
    router.dismissTo("/map");
  };

  const ask = (target: Target) => {
    request.current?.cancel();
    setError(null);
    setAsking({ target, code: null });
    const pending = requestPairing({
      host: target.host,
      port: target.port,
      label: deviceLabel(),
      // React Native and browsers both provide WebSocket.
      socketFactory: (url) => new WebSocket(url),
      random: randomBytes,
      onCode: (code) => setAsking((now) => (now && now.target === target ? { ...now, code } : now)),
    });
    request.current = pending;
    pending.result.then(
      async (info) => {
        if (request.current !== pending) return;
        request.current = null;
        const result = await session.savePairing(info);
        if (result.ok) {
          finish();
          return;
        }
        setAsking(null);
        setError(result.error);
      },
      (reason: unknown) => {
        if (request.current !== pending) return;
        request.current = null;
        setAsking(null);
        if (reason instanceof PairRequestError && reason.code === "cancelled") return;
        setError(reason instanceof PairRequestError ? reason.message : pairRequestMessage("unreachable"));
        if (reason instanceof PairRequestError && (reason.code === "protocol" || reason.code === "tampered")) setShowQr(true);
      },
    );
  };

  const cancel = () => {
    const pending = request.current;
    request.current = null;
    pending?.cancel();
    setAsking(null);
  };

  const pick = (bridge: FoundBridge) => {
    if (!bridge.canApprove) {
      setError(
        bridge.protocol > 0 && bridge.protocol !== PROTOCOL_VERSION
          ? "This bridge and this app are different versions. Update both, then try again."
          : "This bridge is too old to pair this way. Update it, or pair with the QR code on its setup page.",
      );
      setShowQr(true);
      return;
    }
    ask({ name: bridge.name, host: bridge.host, port: bridge.port });
  };

  const askTyped = () => {
    const parsed = parseBridgeAddress(address);
    if (!parsed) {
      setError("That doesn't look like an address. Type something like 192.168.1.20 or homeradar.local.");
      return;
    }
    ask({ name: parsed.host, ...parsed });
  };

  const pairWithLink = async (text: string, scanned = false) => {
    if (handling.current && scanned) return;
    handling.current = true;
    setBusy(true);
    setError(null);
    const setupCode = parseSetupLink(text);
    const result: PairResult = setupCode
      ? await session.claimBridge(setupCode, deviceLabel())
      : isSetupLink(text)
        ? { ok: false, error: "That setup code is damaged. Scan it again." }
        : await session.pairBridge(text);
    if (result.ok && setupCode) {
      // A new bridge has nothing to show yet: go and add things.
      session.startHome();
      router.dismissTo("/");
      router.push("/manage");
      return;
    }
    if (result.ok) {
      finish();
      return;
    }
    setError(result.error);
    setBusy(false);
    // Let the scanner try again after a moment, so one wrong code doesn't spam errors.
    setTimeout(() => {
      handling.current = false;
    }, 1500);
  };

  if (asking) {
    return (
      <SafeAreaView style={styles.safe} edges={["bottom"]}>
        <ScrollView contentContainerStyle={styles.content}>
          <Card>
            {asking.code === null ? (
              <View style={styles.looking}>
                <ActivityIndicator color={colors.accent} />
                <Txt muted style={styles.flex}>
                  Asking {asking.target.name} to pair…
                </Txt>
              </View>
            ) : (
              <View style={styles.stack}>
                <Txt variant="heading">Check the code</Txt>
                <Txt
                  style={styles.code}
                  accessibilityLabel={`Pairing code ${asking.code.split("").join(" ")}`}
                  testID="pair-code"
                >
                  {formatPairingCode(asking.code)}
                </Txt>
                <Txt muted>
                  The bridge now has a request from this {deviceLabel() === "Browser" ? "browser" : deviceLabel()}. On its
                  setup page, or on a phone that's already set up, check the code is the same as this one and tap Approve.
                </Txt>
                <Txt variant="caption">
                  On a phone: HomeRadar's start screen, then Set up. The setup page is on the computer running the bridge
                  (http://localhost:8099), or HomeRadar in Home Assistant's sidebar. If the codes are different, tap Cancel: something else answered.
                </Txt>
                <View style={styles.looking}>
                  <ActivityIndicator color={colors.accent} size="small" />
                  <Txt variant="caption">Waiting for Approve…</Txt>
                </View>
              </View>
            )}
          </Card>
          <Button label="Cancel" icon="close" kind="secondary" onPress={cancel} testID="pair-cancel" />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["bottom"]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Txt muted>
            New bridge with a setup code? Scan it. Otherwise {isDiscoveryAvailable() ? "pick the bridge below" : "type its address below"} and
            approve the request on its setup page, or on a phone that's already set up.
          </Txt>

          {isDiscoveryAvailable() ? (
            <Card>
              <Txt variant="heading">Bridges on your Wi-Fi</Txt>
              <FoundList onPick={pick} />
            </Card>
          ) : null}

          <Card>
            <Txt variant="heading">{isDiscoveryAvailable() ? "Or type its address" : "The bridge's address"}</Txt>
            <Txt variant="caption">
              The setup page shows it under Paired phones, for example 192.168.1.20 or homeradar.local.
            </Txt>
            <TextInput
              value={address}
              onChangeText={setAddress}
              placeholder="192.168.1.20"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={Platform.OS === "ios" ? "url" : "default"}
              returnKeyType="go"
              onSubmitEditing={askTyped}
              style={styles.addressInput}
              accessibilityLabel="Bridge address"
              testID="pair-address"
            />
            <Button
              label="Ask to pair"
              icon="hand-right-outline"
              onPress={askTyped}
              disabled={address.trim().length === 0}
              testID="pair-ask"
            />
          </Card>

          {showQr ? (
            <Card>
              <Txt variant="heading">{CAN_SCAN ? "Scan a code" : "Paste a link"}</Txt>
              <Txt variant="caption">
                The setup code that came with the bridge, or “Pair with a QR code” on its setup page.
              </Txt>
              {CAN_SCAN ? <Scanner onCode={(data) => pairWithLink(data, true)} busy={busy} /> : null}
              <Txt variant="caption">{CAN_SCAN ? "Or paste the link under the code:" : "Paste the link under the code:"}</Txt>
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
                onPress={() => pairWithLink(link)}
                disabled={busy || link.trim().length === 0}
                testID="pair-submit"
              />
            </Card>
          ) : (
            <Button
              label={CAN_SCAN ? "Scan a code" : "Paste a link"}
              icon="qr-code-outline"
              kind="secondary"
              onPress={() => setShowQr(true)}
              testID="pair-show-qr"
            />
          )}

          {busy ? <ActivityIndicator color={colors.accent} /> : null}
          {error ? (
            <Txt color={colors.danger} accessibilityLiveRegion="polite" testID="pair-error">
              {error}
            </Txt>
          ) : null}

          <Txt variant="caption" style={styles.footnote}>
            Pairing gives this phone a key made for it alone, kept in its secure storage. Your Home Assistant token never
            leaves the bridge.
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
  stack: { gap: 12 },
  looking: { flexDirection: "row", alignItems: "center", gap: 12 },
  bridgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radii.sm,
    backgroundColor: colors.cardRaised,
    minHeight: 56,
  },
  pressed: { opacity: 0.7 },
  code: {
    fontFamily: fontFamily.headingBold,
    fontSize: 44,
    lineHeight: 52,
    letterSpacing: 4,
    color: colors.text,
    textAlign: "center",
    fontVariant: ["tabular-nums"],
    paddingVertical: 8,
  },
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
  addressInput: {
    minHeight: 48,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.wall,
    backgroundColor: colors.background,
    color: colors.text,
    paddingHorizontal: 12,
    fontFamily: fontFamily.body,
    fontSize: 16,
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
