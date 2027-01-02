import {
  colors,
  directionFromDeg,
  distance,
  findPlacedRadar,
  normalizeDeg,
  placeFrameTargets,
  placeRadar,
  radarCoverage,
  radToDeg,
  removeRadar,
  snapRadarToWall,
  updateRadar,
  withAlpha,
  type BridgeRadar,
  type Floor,
  type RadarFrame,
  type RadarSensor,
  type SensorPose,
} from "@homeradar/core";
import { router } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { Circle, G, Line, Polygon, Text as SvgText } from "react-native-svg";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";
import { EditorCanvas, type CanvasPointer } from "./EditorCanvas";
import { EditorLayout, editorStyles, errorMessage, type StepContext } from "./ui";

const BODY_HIT_PX = 26;
const HANDLE_HIT_PX = 24;
/** How far out the rotation handle sits, in screen pixels. */
const HANDLE_PX = 64;

const DIRECTIONS = ["right", "down-right", "down", "down-left", "left", "up-left", "up", "up-right"];

/** "down (90°)": which way a radar faces on the plan. */
export function facingText(deg: number): string {
  const index = Math.round(normalizeDeg(deg) / 45) % 8;
  return `${DIRECTIONS[index]} on the plan (${Math.round(normalizeDeg(deg))}°)`;
}

function liveText(frame: RadarFrame | undefined): string {
  if (!frame) return "Waiting for its readings…";
  if (!frame.available) return "Offline: check its power and Wi-Fi.";
  if (frame.targets.length === 0) return "No one in view right now.";
  return frame.targets.length === 1 ? "Sees 1 person now (the dot on the plan)." : `Sees ${frame.targets.length} people now.`;
}

type Drag = { kind: "move" | "rotate"; sensorId: string; pose: SensorPose };

export interface RadarsStepProps {
  ctx: StepContext;
  floors: Floor[];
  saveFloors(floors: Floor[]): Promise<void>;
  radars: BridgeRadar[] | null;
  frames: Map<string, RadarFrame>;
  paired: boolean;
  initialRadar?: string;
  footer: ReactNode;
  next: ReactNode;
}

/**
 * Placing the radars Home Assistant knows about: tap the wall it's on (it
 * sticks there, facing into the room), drag to move it, drag the handle to
 * turn it. The cone and the live dots show at once whether it's right.
 */
export function RadarsStep({ ctx, floors, saveFloors, radars, frames, paired, initialRadar, footer, next }: RadarsStepProps) {
  const { floor, units } = ctx;
  const known = radars ?? [];
  const firstUnplaced = known.find((r) => !findPlacedRadar(floors, r.id))?.id;
  const [active, setActive] = useState<string | null>(
    (initialRadar && known.some((r) => r.id === initialRadar) ? initialRadar : null) ?? firstUnplaced ?? known[0]?.id ?? null,
  );
  const [drag, setDragState] = useState<Drag | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };

  // An initial radar named in the link may arrive after the bridge connects.
  const activeId = active ?? initialRadar ?? firstUnplaced ?? known[0]?.id ?? null;
  const activeRadar = known.find((r) => r.id === activeId);
  const placed = activeId ? findPlacedRadar(floors, activeId) : undefined;
  const placedHere = placed?.floor.id === floor.id ? placed.sensor : undefined;

  // While dragging, show the radar where the finger is.
  const shown: Floor = drag
    ? { ...floor, sensors: floor.sensors.map((s) => (s.id === drag.sensorId ? { ...s, pose: drag.pose } : s)) }
    : floor;

  const choose = (id: string) => {
    setActive(id);
    setConfirmRemove(false);
    setError(null);
  };

  const place = async (at: { x: number; y: number }) => {
    if (!activeId) return;
    if (floor.rooms.length === 0) {
      setError("Draw this floor's rooms first, then place the radars.");
      return;
    }
    const { pose, onWall } = snapRadarToWall(floor, at);
    try {
      await saveFloors(placeRadar(floors, floor.id, activeId, pose));
      setError(onWall ? null : "Not near a wall, so it faces the middle of the room. Drag the handle to turn it.");
    } catch (e) {
      setError(errorMessage(e, "Couldn't place the radar there."));
    }
  };

  const update = async (sensor: RadarSensor, change: { pose?: SensorPose; flipX?: boolean }) => {
    try {
      await ctx.save(updateRadar(floor, sensor.id, change));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, "Couldn't move the radar there."));
    }
  };

  const handlePoint = (pose: SensorPose, k: number) => {
    const f = directionFromDeg(pose.rotationDeg);
    return { x: pose.x + f.x * HANDLE_PX * k, y: pose.y + f.y * HANDLE_PX * k };
  };

  const onPointer = (e: CanvasPointer): boolean | void => {
    const d = dragRef.current;
    if (e.phase === "down") {
      if (placedHere) {
        if (distance(handlePoint(placedHere.pose, e.k), e.point) <= HANDLE_HIT_PX * e.k) {
          setDrag({ kind: "rotate", sensorId: placedHere.id, pose: placedHere.pose });
          return true;
        }
        if (distance(placedHere.pose, e.point) <= BODY_HIT_PX * e.k) {
          setDrag({ kind: "move", sensorId: placedHere.id, pose: placedHere.pose });
          return true;
        }
      }
      return false;
    }
    if (e.phase === "tap") {
      // Tapping another radar picks it; tapping anywhere else puts the chosen one there.
      const other = floor.sensors.find((s) => s.entityPrefix !== activeId && distance(s.pose, e.point) <= BODY_HIT_PX * e.k);
      if (other) choose(other.entityPrefix);
      else void place(e.point);
      return;
    }
    if (!d) return;
    if (e.phase === "move") {
      if (d.kind === "rotate") {
        const angle = radToDeg(Math.atan2(e.point.y - d.pose.y, e.point.x - d.pose.x));
        setDrag({ ...d, pose: { ...d.pose, rotationDeg: normalizeDeg(Math.round(angle / 5) * 5) } });
      } else {
        const snapped = snapRadarToWall(floor, e.point);
        const pose = snapped.onWall ? snapped.pose : { ...d.pose, x: e.point.x, y: e.point.y };
        setDrag({ ...d, pose });
      }
    } else if (e.phase === "up") {
      setDrag(null);
      const sensor = floor.sensors.find((s) => s.id === d.sensorId);
      if (sensor) void update(sensor, { pose: d.pose });
    } else if (e.phase === "cancel") {
      setDrag(null);
    }
  };

  const overlay = (k: number) => (
    <G>
      {shown.sensors.map((sensor) => {
        const isActive = sensor.entityPrefix === activeId;
        const fan = radarCoverage(sensor);
        const f = directionFromDeg(sensor.pose.rotationDeg);
        const r = { x: -f.y, y: f.x };
        const half = 9 * k;
        const handle = handlePoint(sensor.pose, k);
        const frame = frames.get(sensor.entityPrefix);
        const targets = frame ? placeFrameTargets(frame, sensor) : [];
        const name = known.find((x) => x.id === sensor.entityPrefix)?.name ?? sensor.entityPrefix.replace(/^sensor\./, "");
        return (
          <G key={sensor.id}>
            <Polygon
              points={fan.map((p) => `${p.x},${p.y}`).join(" ")}
              fill={withAlpha(colors.accent, isActive ? 0.13 : 0.05)}
              stroke={withAlpha(colors.accent, isActive ? 0.7 : 0.3)}
              strokeWidth={1.2 * k}
              strokeDasharray={`${5 * k} ${4 * k}`}
            />
            {targets.map((t) => (
              <G key={`${sensor.id}-t${t.index}`}>
                <Circle cx={t.at.x} cy={t.at.y} r={9 * k} fill={withAlpha(colors.warn, 0.3)} stroke={colors.warn} strokeWidth={2 * k} />
                <SvgText x={t.at.x} y={t.at.y + 3.5 * k} fontSize={9 * k} fontFamily={fontFamily.bodySemiBold} fill={colors.text} textAnchor="middle">
                  {t.index}
                </SvgText>
              </G>
            ))}
            <Line
              x1={sensor.pose.x - r.x * half}
              y1={sensor.pose.y - r.y * half}
              x2={sensor.pose.x + r.x * half}
              y2={sensor.pose.y + r.y * half}
              stroke={isActive ? colors.accent : colors.muted}
              strokeWidth={6 * k}
              strokeLinecap="round"
            />
            {/* The radar's right-hand side (its +x), to check left and right while walking past it. */}
            <Circle cx={sensor.pose.x + r.x * (half + 6 * k)} cy={sensor.pose.y + r.y * (half + 6 * k)} r={2.5 * k} fill={isActive ? colors.accent : colors.muted} />
            {isActive ? (
              <G>
                <SvgText
                  x={sensor.pose.x - f.x * 16 * k}
                  y={sensor.pose.y - f.y * 16 * k + 4 * k}
                  fontSize={10.5 * k}
                  fontFamily={fontFamily.bodySemiBold}
                  fill={colors.accent}
                  textAnchor="middle"
                >
                  {name}
                </SvgText>
                <Line x1={sensor.pose.x} y1={sensor.pose.y} x2={handle.x} y2={handle.y} stroke={colors.accent} strokeWidth={1.5 * k} />
                <Circle cx={handle.x} cy={handle.y} r={10 * k} fill={colors.background} stroke={colors.accent} strokeWidth={2.5 * k} />
                <Circle cx={handle.x} cy={handle.y} r={3 * k} fill={colors.accent} />
              </G>
            ) : null}
          </G>
        );
      })}
    </G>
  );

  const roomName = (sensor: RadarSensor, on: Floor) => on.rooms.find((r) => r.id === sensor.roomId)?.name ?? "a room";

  let body: ReactNode;
  if (!paired) {
    body = (
      <Card>
        <Txt variant="heading">Pair the bridge first</Txt>
        <Txt muted>
          Radars come from the HomeRadar Bridge. Pair this phone with it, then come back to place
          them.
        </Txt>
        <Button label="Pair with bridge" icon="qr-code-outline" kind="secondary" onPress={() => router.push("/pair")} />
      </Card>
    );
  } else if (radars === null) {
    body = <Txt muted>Connecting to the bridge to list your radars…</Txt>;
  } else if (known.length === 0) {
    body = (
      <Txt muted>
        The bridge has no radars yet. Without Home Assistant, add your room boxes under Set up, on the start screen. With
        it, the bridge looks for ESPHome LD2450 sensors named like sensor.kitchen_radar_target_1_xy (or _target_1_x and
        _y).
      </Txt>
    );
  } else {
    const frame = activeId ? frames.get(activeId) : undefined;
    body = (
      <>
        <Card>
          <Txt variant="heading">Radars</Txt>
          {known.map((radar, i) => {
            const where = findPlacedRadar(floors, radar.id);
            const status = !where
              ? "Not on the plan yet"
              : where.floor.id === floor.id
                ? `Here, in the ${roomName(where.sensor, where.floor)}`
                : `On the ${where.floor.name} floor`;
            const selected = radar.id === activeId;
            return (
              <Pressable
                key={radar.id}
                onPress={() => choose(radar.id)}
                style={[editorStyles.listRow, i > 0 && editorStyles.divider]}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityLabel={`${radar.name}, ${status}`}
                testID={`pick-radar-${radar.id}`}
              >
                <View style={{ flexShrink: 1 }}>
                  <Txt variant="label" color={selected ? colors.accent : colors.text}>
                    {radar.name}
                  </Txt>
                  <Txt variant="mono">{radar.id}</Txt>
                </View>
                <Txt variant="caption" color={where ? colors.text : colors.muted} style={{ textAlign: "right", flexShrink: 1 }}>
                  {status}
                </Txt>
              </Pressable>
            );
          })}
        </Card>

        {activeRadar ? (
          <Card testID="active-radar">
            <Txt variant="heading">{activeRadar.name}</Txt>
            {!placed ? (
              <Txt muted>
                Tap the wall it's mounted on. It sticks to the nearest wall and faces straight into the room; turn it
                afterwards if it's angled.
              </Txt>
            ) : !placedHere ? (
              <Txt muted>It's on the {placed.floor.name} floor. Tap the plan to move it to this floor instead.</Txt>
            ) : (
              <>
                <Txt testID="radar-placement">
                  In the {roomName(placedHere, floor)}, facing {facingText(placedHere.pose.rotationDeg)}.
                </Txt>
                <Txt variant="caption">Drag it along the walls to move it; drag the round handle to turn it. Tap elsewhere to put it there.</Txt>
                <View style={editorStyles.buttonRow}>
                  <Button
                    label="−15°"
                    kind="secondary"
                    compact
                    accessibilityHint="Turns the radar anticlockwise"
                    onPress={() => update(placedHere, { pose: { ...placedHere.pose, rotationDeg: placedHere.pose.rotationDeg - 15 } })}
                    testID="rotate-left"
                  />
                  <Button
                    label="+15°"
                    kind="secondary"
                    compact
                    accessibilityHint="Turns the radar clockwise"
                    onPress={() => update(placedHere, { pose: { ...placedHere.pose, rotationDeg: placedHere.pose.rotationDeg + 15 } })}
                    testID="rotate-right"
                  />
                  <Button
                    label="Face into the room"
                    kind="ghost"
                    compact
                    onPress={() => {
                      const snapped = snapRadarToWall(floor, placedHere.pose);
                      void update(placedHere, { pose: snapped.onWall ? snapped.pose : placedHere.pose });
                    }}
                  />
                </View>
                <View style={editorStyles.block}>
                  <Txt variant="label">Check it</Txt>
                  <Txt variant="caption" testID="radar-live">
                    {liveText(frame)}
                  </Txt>
                  <Txt variant="caption">
                    Walk slowly across the room in front of it. Your dot should follow you. If it moves the opposite way
                    left-to-right (for example, the radar is mounted upside down), swap its sides.
                  </Txt>
                  <View style={editorStyles.buttonRow}>
                    <Button
                      label={placedHere.flipX ? "Left and right: swapped" : "Left and right: normal"}
                      kind="secondary"
                      icon={placedHere.flipX ? "swap-horizontal" : "arrow-forward"}
                      compact
                      onPress={() => update(placedHere, { flipX: !placedHere.flipX })}
                      testID="flip-x"
                    />
                  </View>
                </View>
                <View style={editorStyles.buttonRow}>
                  <Button
                    label={confirmRemove ? "Tap again to remove" : "Take off the plan"}
                    kind="danger"
                    icon="trash-outline"
                    compact
                    onPress={() => {
                      if (!confirmRemove) return setConfirmRemove(true);
                      setConfirmRemove(false);
                      void ctx.save(removeRadar(floor, placedHere.id));
                    }}
                    testID="remove-radar"
                  />
                </View>
              </>
            )}
          </Card>
        ) : null}
      </>
    );
  }

  return (
    <EditorLayout
      tabs={ctx.tabs}
      error={error}
      canvas={
        <EditorCanvas
          floor={shown}
          width={ctx.canvas.width}
          height={ctx.canvas.height}
          units={units}
          darken={ctx.darken}
          onPointer={onPointer}
          renderOverlay={overlay}
          accessibilityLabel={
            activeRadar
              ? `Floor plan. Tap the wall where ${activeRadar.name} is mounted.`
              : "Floor plan with the radars on this floor."
          }
          testID="plan-canvas"
        />
      }
    >
      {body}
      {next}
      {footer}
    </EditorLayout>
  );
}
