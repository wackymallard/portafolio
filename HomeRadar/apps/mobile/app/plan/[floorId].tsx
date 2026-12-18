import {
  createEmptyFloor,
  defaultDrawnFloorSizeMm,
  guessMmPerPx,
  setFloorImage,
  startDrawnFloor,
  type Floor,
  type RadarFrame,
} from "@homeradar/core";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { LengthInput } from "@/components/LengthInput";
import { Txt } from "@/components/Txt";
import { RadarsStep } from "@/editor/RadarsStep";
import { RoomsStep } from "@/editor/RoomsStep";
import { ScaleStep } from "@/editor/ScaleStep";
import { SizeStep } from "@/editor/SizeStep";
import { editorStyles, errorMessage, StepTabs, type EditorStep, type StepContext } from "@/editor/ui";
import { useSession } from "@/session/SessionProvider";
import { pickPlanImage, type ImageSource } from "@/storage/imageImport";
import { deleteUnusedImages, storePickedImage } from "@/storage/planStore";
import { colors } from "@/theme";

export default function EditFloorPlan() {
  const params = useLocalSearchParams<{ floorId: string; step?: string; radar?: string }>();
  const session = useSession();
  const floor = session.homeFloors.find((f) => f.id === params.floorId);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  useEffect(() => {
    // Paired: connect while editing, to list Home Assistant areas and radars and show live readings.
    if (session.pairing && session.mode !== "home") session.startHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.pairing]);

  const firstStep = (f: Floor | undefined): EditorStep => {
    if (params.step === "radars" && f && f.rooms.length > 0) return "radars";
    if (f?.image && !f.image.calibrated) return "scale";
    return "rooms";
  };
  const [step, setStep] = useState<EditorStep>(() => firstStep(floor));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [drawSize, setDrawSize] = useState(() => defaultDrawnFloorSizeMm(session.units));
  useEffect(() => setDrawSize(defaultDrawnFloorSizeMm(session.units)), [session.units]);

  const frames = useMemo(
    () => new Map<string, RadarFrame>((session.bridge?.live?.radars ?? []).map((f) => [f.id, f])),
    [session.bridge?.live],
  );

  if (!floor) {
    return (
      <SafeAreaView style={styles.safe}>
        <Txt muted style={styles.pad}>
          That floor doesn't exist.
        </Txt>
      </SafeAreaView>
    );
  }

  const title = `${floor.name} floor`;
  const save = (next: Floor) => session.saveHomeFloor(next);

  const upload = async (source: ImageSource) => {
    setBusy(true);
    setError(null);
    try {
      const picked = await pickPlanImage(source);
      if (!picked) return;
      const stored = await storePickedImage(picked);
      const empty: Floor = { ...floor, rooms: [], sensors: [] };
      const next = setFloorImage(
        empty,
        { uri: stored.uri, hash: stored.hash, bytes: stored.bytes, widthPx: picked.width, heightPx: picked.height },
        guessMmPerPx(picked.width, picked.height),
        false,
      );
      await save(next);
      void deleteUnusedImages(session.homeFloors.map((f) => (f.id === next.id ? next : f)));
      setReplace(false);
      setStep("scale");
    } catch (e) {
      console.warn("HomeRadar: image import failed", e);
      setError(e instanceof Error && /PNG|JPEG/.test(e.message) ? e.message : "That picture couldn't be opened. Try a PNG or JPEG.");
    } finally {
      setBusy(false);
    }
  };

  const startDrawing = async () => {
    try {
      await save(startDrawnFloor(floor, drawSize.widthMm, drawSize.heightMm));
      setError(null);
      setStep("rooms");
    } catch (e) {
      setError(errorMessage(e, "Couldn't start the floor."));
    }
  };

  const resetFloor = async () => {
    if (!confirmReset) return setConfirmReset(true);
    setConfirmReset(false);
    const next = createEmptyFloor(floor.id, floor.name, floor.level);
    await save(next);
    void deleteUnusedImages(session.homeFloors.map((f) => (f.id === next.id ? next : f)));
    setStep("rooms");
  };

  const finish = () => {
    if (session.mode !== "home") session.startHome();
    router.dismissTo("/map");
  };

  // --- a new floor: draw it, or trace a picture -------------------------------

  if (!floor.image && !floor.drawn) {
    return (
      <SafeAreaView style={styles.safe} edges={["bottom"]}>
        <Stack.Screen options={{ title }} />
        <ScrollView contentContainerStyle={styles.pad} keyboardShouldPersistTaps="handled">
          <Txt muted>How do you want to make the {floor.name.toLowerCase()} floor's plan?</Txt>
          <Card>
            <Txt variant="heading">Draw it on a grid</Txt>
            <Txt muted>
              No plan needed: start with the outside size of the floor (at its widest and deepest), then draw each room
              with its measurements. You can change the size later.
            </Txt>
            <View style={editorStyles.fieldRow} key={`w-${session.units}`}>
              <Txt variant="label" style={editorStyles.fieldLabel}>
                Width
              </Txt>
              <LengthInput
                units={session.units}
                initialMm={defaultDrawnFloorSizeMm(session.units).widthMm}
                onChangeMm={(widthMm) => setDrawSize((s) => ({ ...s, widthMm }))}
                label="Floor width"
                testID="new-floor-width"
              />
            </View>
            <View style={editorStyles.fieldRow} key={`d-${session.units}`}>
              <Txt variant="label" style={editorStyles.fieldLabel}>
                Depth
              </Txt>
              <LengthInput
                units={session.units}
                initialMm={defaultDrawnFloorSizeMm(session.units).heightMm}
                onChangeMm={(heightMm) => setDrawSize((s) => ({ ...s, heightMm }))}
                label="Floor depth"
                testID="new-floor-depth"
              />
            </View>
            <Button label="Start drawing" icon="grid-outline" onPress={startDrawing} testID="start-drawing" />
          </Card>
          <Card>
            <Txt variant="heading">Trace a picture</Txt>
            <Txt muted>
              A photo of a printed plan, a screenshot or an exported image. You set its scale from one wall you know, then
              trace the rooms over it. A straight-on picture is most accurate.
            </Txt>
            {busy ? <ActivityIndicator color={colors.accent} /> : null}
            <View style={editorStyles.buttonRow}>
              <Button label="From Photos" icon="images-outline" kind="secondary" onPress={() => upload("photos")} disabled={busy} testID="pick-photos" />
              <Button label="From Files" icon="document-outline" kind="secondary" onPress={() => upload("files")} disabled={busy} testID="pick-file" />
            </View>
          </Card>
          {error ? <Txt color={colors.danger}>{error}</Txt> : null}
          <Txt variant="caption">
            Plans stay on this phone and, once paired, on your HomeRadar Bridge, so your other phones get them too.
          </Txt>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // --- the editor -------------------------------------------------------------

  const calibrated = !floor.image || floor.image.calibrated;
  const steps = [
    floor.image ? { id: "scale" as const, label: "Scale" } : { id: "size" as const, label: "Size" },
    { id: "rooms" as const, label: "Rooms", disabled: !calibrated },
    { id: "radars" as const, label: "Radars", disabled: !calibrated || floor.rooms.length === 0 },
  ];
  // A step that no longer applies (a picture replaced by a grid…) falls back to a sensible one.
  const current: EditorStep =
    steps.some((s) => s.id === step && !s.disabled) ? step : calibrated ? "rooms" : floor.image ? "scale" : "size";

  const ctx: StepContext = {
    floor,
    units: session.units,
    canvas: {
      width: Math.min(windowWidth, 720) - 32,
      height: Math.max(220, Math.round(windowHeight * 0.44)),
    },
    darken: session.darkPlan,
    tabs: <StepTabs steps={steps} current={current} onChange={setStep} />,
    save,
  };

  const footer = (
    <View style={styles.footer}>
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
      {floor.image ? (
        replace ? (
          <Card>
            <Txt>
              {floor.rooms.length > 0
                ? "A new picture takes the rooms and radars off this floor; you'll set the scale again and redraw them."
                : "Choose the new picture."}
            </Txt>
            {busy ? <ActivityIndicator color={colors.accent} /> : null}
            <View style={editorStyles.buttonRow}>
              <Button label="Photos" icon="images-outline" compact onPress={() => upload("photos")} disabled={busy} />
              <Button label="Files" icon="document-outline" kind="secondary" compact onPress={() => upload("files")} disabled={busy} />
              <Button label="Cancel" kind="ghost" compact onPress={() => setReplace(false)} />
            </View>
          </Card>
        ) : (
          <Button label="Replace picture" kind="ghost" icon="swap-horizontal" compact onPress={() => setReplace(true)} />
        )
      ) : null}
      <Button
        label={confirmReset ? "Tap again to clear this floor" : "Start this floor again"}
        kind="ghost"
        icon="refresh"
        compact
        onPress={resetFloor}
        accessibilityHint="Removes this floor's picture or grid, its rooms and its radars"
        testID="reset-floor"
      />
    </View>
  );

  const doneButton = <Button label="Done, show the map" icon="map-outline" kind={current === "radars" ? "primary" : "secondary"} onPress={finish} testID="finish" />;

  let content;
  switch (current) {
    case "scale":
      content = <ScaleStep key={floor.image?.uri} ctx={ctx} onDone={() => setStep("rooms")} footer={footer} />;
      break;
    case "size":
      content = <SizeStep ctx={ctx} onDone={() => setStep("rooms")} footer={footer} />;
      break;
    case "rooms":
      content = (
        <RoomsStep
          key={floor.image?.uri ?? "drawn"}
          ctx={ctx}
          areas={session.areas}
          connecting={Boolean(session.pairing) && !session.bridge?.home}
          footer={footer}
          next={
            <View style={styles.next}>
              <Button label="Next: place the radars" icon="radio-outline" onPress={() => setStep("radars")} testID="next-radars" />
              {doneButton}
            </View>
          }
        />
      );
      break;
    case "radars":
      content = (
        <RadarsStep
          ctx={ctx}
          floors={session.homeFloors}
          saveFloors={session.saveHomeFloors}
          radars={session.bridge?.home ? session.bridge.home.radars : null}
          frames={frames}
          paired={Boolean(session.pairing)}
          initialRadar={params.radar}
          footer={footer}
          next={doneButton}
        />
      );
      break;
  }

  return (
    <SafeAreaView style={styles.safe} edges={["bottom"]}>
      <Stack.Screen options={{ title }} />
      {content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  pad: { padding: 16, gap: 16, width: "100%", maxWidth: 720, alignSelf: "center" },
  footer: { gap: 8, marginTop: 8, alignItems: "flex-start" },
  next: { gap: 8 },
});
