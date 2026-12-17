import {
  addRectRoom,
  areaMatchingRoomName,
  calibrateScale,
  distance,
  formatMetres,
  guessMmPerPx,
  linkRoomToArea,
  MIN_CALIBRATION_PX,
  MIN_ROOM_SIDE_MM,
  parseMetres,
  PlanEditError,
  removeRoom,
  renameRoom,
  rescaleFloor,
  roomBounds,
  ROOM_NAME_SUGGESTIONS,
  setFloorImage,
  suggestRoomName,
  type Floor,
  type FloorImage,
  type HaArea,
  type Point,
  type Rect,
  type Room,
} from "@homeradar/core";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { EmptyState } from "@/components/EmptyState";
import { Txt } from "@/components/Txt";
import { PlanCanvas, type CanvasMode } from "@/editor/PlanCanvas";
import { useSession } from "@/session/SessionProvider";
import { pickPlanImage, type ImageSource } from "@/storage/imageImport";
import { deleteFloorImage, persistFloorImage } from "@/storage/planStore";
import { colors, fontFamily, radii } from "@/theme";

type FloorWithImage = Floor & { image: FloorImage };

function defaultPins(image: FloorImage | undefined): [Point, Point] {
  const w = image?.widthPx ?? 1000;
  const h = image?.heightPx ?? 1000;
  return [
    { x: w * 0.25, y: h * 0.5 },
    { x: w * 0.75, y: h * 0.5 },
  ];
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof PlanEditError ? error.message : fallback;
}

/** The Home Assistant area a room shows people from: its link, or else the area with its name. */
function areaForRoom(room: Room, areas: HaArea[]): { area: HaArea | undefined; how: "link" | "name" | "none" } {
  if (room.haAreaId) return { area: areas.find((a) => a.id === room.haAreaId), how: "link" };
  const byName = areaMatchingRoomName(room, areas);
  return byName ? { area: byName, how: "name" } : { area: undefined, how: "none" };
}

function areaCaption(room: Room, areas: HaArea[]): string {
  const { area, how } = areaForRoom(room, areas);
  if (how === "link") {
    return area
      ? `Shows people whose phone is in the “${area.name}” area.`
      : `Linked to an area Home Assistant no longer has (${room.haAreaId}). Pick another.`;
  }
  if (how === "name") return `Matched by name to the “${area!.name}” area.`;
  return "No Home Assistant area has this name. Pick one so people show up in this room.";
}

export default function EditFloorPlan() {
  const { floorId } = useLocalSearchParams<{ floorId: string }>();
  const session = useSession();
  const floor = session.homeFloors.find((f) => f.id === floorId);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const areas = session.bridge?.home?.areas ?? [];

  useEffect(() => {
    // Paired: connect while editing so rooms can be linked to Home Assistant areas.
    if (session.pairing && session.mode !== "home") session.startHome();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [step, setStep] = useState<CanvasMode>(floor?.image?.calibrated ? "rooms" : "scale");
  const [pins, setPins] = useState<[Point, Point]>(() => defaultPins(floor?.image));
  const [lengthText, setLengthText] = useState("");
  const [pendingRect, setPendingRect] = useState<Rect | null>(null);
  const [roomName, setRoomName] = useState("");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);

  const imageUri = floor?.image?.uri;
  useEffect(() => {
    // A new image: start again from the scale step.
    setPins(defaultPins(floor?.image));
    setPendingRect(null);
    setSelectedRoomId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUri]);

  if (!floor) {
    return (
      <SafeAreaView style={styles.safe}>
        <Txt muted style={styles.pad}>
          That floor doesn't exist.
        </Txt>
      </SafeAreaView>
    );
  }

  const save = async (next: Floor) => {
    setError(null);
    await session.saveHomeFloor(next);
  };

  const upload = async (source: ImageSource) => {
    setBusy(true);
    setError(null);
    try {
      const picked = await pickPlanImage(source);
      if (!picked) return;
      const uri = await persistFloorImage(floor.id, picked);
      const previous = floor.image?.uri;
      const next = setFloorImage(
        { ...floor, rooms: [], sensors: [] },
        { uri, widthPx: picked.width, heightPx: picked.height },
        guessMmPerPx(picked.width, picked.height),
        false,
      );
      await save(next);
      if (previous && previous !== uri) await deleteFloorImage(previous);
      setStep("scale");
      setConfirmReplace(false);
      setLengthText("");
    } catch (e) {
      console.warn("HomeRadar: image import failed", e);
      setError("That image couldn't be opened. Try a PNG or JPEG.");
    } finally {
      setBusy(false);
    }
  };

  const title = `${floor.name} floor plan`;

  if (!floor.image) {
    return (
      <SafeAreaView style={styles.safe} edges={["bottom"]}>
        <Stack.Screen options={{ title }} />
        <ScrollView contentContainerStyle={styles.pad}>
          <EmptyState
            icon="cloud-upload-outline"
            title={`Upload the ${floor.name} plan`}
            body="A photo of a printed plan, a screenshot or an exported image all work. A straight-on picture gives the most accurate map."
          >
            {busy ? <ActivityIndicator color={colors.accent} /> : null}
            <Button label="Choose from Photos" icon="images-outline" onPress={() => upload("photos")} disabled={busy} testID="pick-photos" />
            <Button label="Choose a file" icon="document-outline" kind="secondary" onPress={() => upload("files")} disabled={busy} testID="pick-file" />
          </EmptyState>
          {error ? <Txt color={colors.danger}>{error}</Txt> : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  const withImage = floor as FloorWithImage;
  const image = withImage.image;
  const canvasMaxWidth = Math.min(windowWidth, 720) - 32;
  const canvasMaxHeight = Math.round(windowHeight * 0.46);

  // Scale step
  const lengthMm = parseMetres(lengthText);
  const pinPx = distance(pins[0], pins[1]);
  const previewMmPerPx = Number.isFinite(lengthMm) && pinPx >= MIN_CALIBRATION_PX ? lengthMm / pinPx : null;

  const applyScale = async () => {
    try {
      const mmPerPx = calibrateScale(pins[0], pins[1], lengthMm);
      await save(rescaleFloor(withImage, mmPerPx));
      setStep("rooms");
    } catch (e) {
      setError(errorMessage(e, "Couldn't set the scale."));
    }
  };

  // Rooms step
  const toMm = (r: Rect): Rect => ({
    x: r.x * image.mmPerPx,
    y: r.y * image.mmPerPx,
    width: r.width * image.mmPerPx,
    height: r.height * image.mmPerPx,
  });

  const onDrawRect = (rect: Rect) => {
    const mm = toMm(rect);
    if (mm.width < MIN_ROOM_SIDE_MM || mm.height < MIN_ROOM_SIDE_MM) {
      setError(`That's smaller than ${formatMetres(MIN_ROOM_SIDE_MM)} on a side. Drag across the whole room.`);
      return;
    }
    setError(null);
    setSelectedRoomId(null);
    setPendingRect(rect);
    setRoomName(suggestRoomName(floor));
  };

  const addRoom = async () => {
    if (!pendingRect) return;
    try {
      const { floor: next } = addRectRoom(floor, toMm(pendingRect), roomName);
      await save(next);
      setPendingRect(null);
    } catch (e) {
      setError(errorMessage(e, "Couldn't add that room."));
    }
  };

  const selectRoom = (roomId: string | null) => {
    setError(null);
    setPendingRect(null);
    setSelectedRoomId(roomId);
    setRenameText(floor.rooms.find((r) => r.id === roomId)?.name ?? "");
  };

  const selectedRoom = floor.rooms.find((r) => r.id === selectedRoomId);
  // With the bridge connected, suggest your Home Assistant area names: a room
  // with the same name as an area matches it automatically.
  const usedAreaIds = new Set(floor.rooms.map((r) => areaForRoom(r, areas).area?.id).filter(Boolean));
  const suggestionPool = areas.length > 0 ? areas.filter((a) => !usedAreaIds.has(a.id)).map((a) => a.name) : ROOM_NAME_SUGGESTIONS;
  const unusedSuggestions = suggestionPool
    .filter((name) => !floor.rooms.some((r) => r.name.toLowerCase() === name.toLowerCase()))
    .slice(0, areas.length > 0 ? 12 : 6);

  const linkArea = (room: Room, areaId: string | null) => save(linkRoomToArea(floor, room.id, areaId));

  const finish = () => {
    if (session.mode !== "home") session.startHome();
    router.dismissTo("/map");
  };

  return (
    <SafeAreaView style={styles.safe} edges={["bottom"]}>
      <Stack.Screen options={{ title }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.canvasArea}>
          <PlanCanvas
            floor={withImage}
            mode={step}
            maxWidth={canvasMaxWidth}
            maxHeight={canvasMaxHeight}
            pins={pins}
            onPinsChange={setPins}
            onDrawRect={onDrawRect}
            pendingRect={pendingRect}
            selectedRoomId={selectedRoomId}
            onSelectRoom={selectRoom}
            darken={session.darkPlan}
          />
        </View>

        <ScrollView contentContainerStyle={styles.controls} keyboardShouldPersistTaps="handled">
          <View style={styles.steps} accessibilityRole="tablist">
            {(["scale", "rooms"] as const).map((s, i) => {
              const disabled = s === "rooms" && !image.calibrated;
              const selected = step === s;
              return (
                <Pressable
                  key={s}
                  onPress={() => !disabled && setStep(s)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected, disabled }}
                  style={[styles.stepTab, selected && styles.stepSelected, disabled && styles.stepDisabled]}
                  testID={`step-${s}`}
                >
                  <Txt variant="label" color={selected ? colors.text : colors.muted}>
                    {i + 1} · {s === "scale" ? "Set scale" : "Mark rooms"}
                  </Txt>
                </Pressable>
              );
            })}
          </View>

          {error ? (
            <Txt color={colors.danger} accessibilityLiveRegion="polite">
              {error}
            </Txt>
          ) : null}

          {step === "scale" ? (
            <Card>
              <Txt variant="heading">Set the scale</Txt>
              <Txt muted>
                Drag the two pins onto both ends of one wall whose length you know (an outside wall is easiest), then
                type its length.
              </Txt>
              <View style={styles.inputRow}>
                <TextInput
                  value={lengthText}
                  onChangeText={setLengthText}
                  placeholder="e.g. 4.2"
                  placeholderTextColor={colors.muted}
                  keyboardType="decimal-pad"
                  style={[styles.input, styles.lengthInput]}
                  accessibilityLabel="Wall length in metres"
                  returnKeyType="done"
                  onSubmitEditing={applyScale}
                  testID="wall-length"
                />
                <Txt muted>m</Txt>
                <Button label="Set scale" onPress={applyScale} compact testID="set-scale" />
              </View>
              {previewMmPerPx ? (
                <Txt variant="caption">
                  That makes this floor about {formatMetres(image.widthPx * previewMmPerPx)} ×{" "}
                  {formatMetres(image.heightPx * previewMmPerPx)}.
                </Txt>
              ) : null}
              {image.calibrated ? (
                <Txt variant="caption">
                  Current scale: {formatMetres(floor.widthMm)} × {formatMetres(floor.heightMm)} (1 px ={" "}
                  {image.mmPerPx.toFixed(1)} mm). Setting it again keeps your rooms in place.
                </Txt>
              ) : null}
            </Card>
          ) : null}

          {step === "rooms" && pendingRect ? (
            <Card>
              <Txt variant="heading">Name this room</Txt>
              <TextInput
                value={roomName}
                onChangeText={setRoomName}
                autoFocus
                placeholder="Room name"
                placeholderTextColor={colors.muted}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={addRoom}
                accessibilityLabel="Room name"
                testID="room-name"
              />
              <View style={styles.chips}>
                {unusedSuggestions.map((name) => (
                  <Pressable key={name} onPress={() => setRoomName(name)} style={styles.chip} accessibilityRole="button">
                    <Txt variant="caption" color={colors.text}>
                      {name}
                    </Txt>
                  </Pressable>
                ))}
              </View>
              <View style={styles.buttonRow}>
                <Button label="Add room" icon="checkmark" onPress={addRoom} compact testID="add-room" />
                <Button label="Cancel" kind="ghost" onPress={() => setPendingRect(null)} compact />
              </View>
            </Card>
          ) : null}

          {step === "rooms" && selectedRoom ? (
            <Card>
              <Txt variant="heading">Edit room</Txt>
              <TextInput
                value={renameText}
                onChangeText={setRenameText}
                placeholder="Room name"
                placeholderTextColor={colors.muted}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={() => save(renameRoom(floor, selectedRoom.id, renameText))}
                accessibilityLabel="Room name"
              />
              {areas.length > 0 ? (
                <View style={styles.areaBlock}>
                  <Txt variant="label">Home Assistant area</Txt>
                  <Txt variant="caption" testID="area-caption">
                    {areaCaption(selectedRoom, areas)}
                  </Txt>
                  <View style={styles.chips} accessibilityRole="radiogroup">
                    {[{ id: null, name: "By name" }, ...areas].map((area) => {
                      const selected = (selectedRoom.haAreaId ?? null) === area.id;
                      return (
                        <Pressable
                          key={area.id ?? "auto"}
                          onPress={() => linkArea(selectedRoom, area.id)}
                          style={[styles.chip, selected && styles.chipSelected]}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          testID={`area-${area.id ?? "auto"}`}
                        >
                          <Txt variant="caption" color={selected ? colors.accent : colors.text}>
                            {area.name}
                          </Txt>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : session.pairing ? (
                <Txt variant="caption">Connecting to the bridge to list your Home Assistant areas…</Txt>
              ) : null}
              <View style={styles.buttonRow}>
                <Button
                  label="Save name"
                  compact
                  onPress={() => save(renameRoom(floor, selectedRoom.id, renameText)).then(() => selectRoom(null))}
                />
                <Button
                  label="Delete room"
                  kind="danger"
                  icon="trash-outline"
                  compact
                  onPress={() => save(removeRoom(floor, selectedRoom.id)).then(() => selectRoom(null))}
                />
                <Button label="Done" kind="ghost" compact onPress={() => selectRoom(null)} />
              </View>
            </Card>
          ) : null}

          {step === "rooms" && !pendingRect && !selectedRoom ? (
            <Txt muted>
              Drag across the plan to draw each room as a rectangle. Tap a room to rename or delete it. Rooms that touch
              are treated as connected.
            </Txt>
          ) : null}

          {step === "rooms" && floor.rooms.length > 0 ? (
            <Card>
              <Txt variant="heading">
                {floor.rooms.length === 1 ? "1 room" : `${floor.rooms.length} rooms`}
              </Txt>
              {floor.rooms.map((room) => {
                const b = roomBounds(room);
                return (
                  <Pressable
                    key={room.id}
                    onPress={() => selectRoom(room.id)}
                    style={styles.roomRow}
                    accessibilityRole="button"
                    accessibilityLabel={`${room.name}, ${formatMetres(b.width)} by ${formatMetres(b.height)}`}
                  >
                    <Txt variant="label" color={room.id === selectedRoomId ? colors.accent : colors.text}>
                      {room.name}
                    </Txt>
                    <Txt variant="caption">
                      {formatMetres(b.width)} × {formatMetres(b.height)}
                      {areas.length > 0 ? ` · ${areaForRoom(room, areas).area?.name ?? "no area"}` : ""}
                    </Txt>
                  </Pressable>
                );
              })}
            </Card>
          ) : null}

          {step === "rooms" && floor.rooms.length > 0 ? (
            <Button label="Done, show the map" icon="map-outline" onPress={finish} testID="finish" />
          ) : null}

          {confirmReplace ? (
            <Card>
              <Txt>
                {floor.rooms.length > 0
                  ? `A new image removes the ${floor.rooms.length === 1 ? "room" : `${floor.rooms.length} rooms`} on this floor.`
                  : "Choose the new image."}
              </Txt>
              <View style={styles.buttonRow}>
                <Button label="Photos" icon="images-outline" compact onPress={() => upload("photos")} disabled={busy} />
                <Button label="Files" icon="document-outline" kind="secondary" compact onPress={() => upload("files")} disabled={busy} />
                <Button label="Cancel" kind="ghost" compact onPress={() => setConfirmReplace(false)} />
              </View>
            </Card>
          ) : (
            <Button label="Replace image" kind="ghost" icon="swap-horizontal" compact onPress={() => setConfirmReplace(true)} />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  pad: { padding: 16, gap: 16 },
  canvasArea: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  controls: { padding: 16, gap: 12, width: "100%", maxWidth: 720, alignSelf: "center" },
  steps: { flexDirection: "row", backgroundColor: colors.card, borderRadius: radii.md, padding: 4, gap: 4 },
  stepTab: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radii.sm },
  stepSelected: { backgroundColor: colors.cardRaised },
  stepDisabled: { opacity: 0.5 },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  lengthInput: { flex: 1, minWidth: 0 },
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
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.cardRaised,
    borderWidth: 1,
    borderColor: colors.wall,
  },
  chipSelected: { borderColor: colors.accent },
  areaBlock: { gap: 6 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  roomRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 36 },
});
