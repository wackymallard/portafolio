import {
  calibrateScale,
  clamp,
  colors,
  distance,
  formatLength,
  formatSize,
  MIN_CALIBRATION_PX,
  rescaleFloor,
  withAlpha,
  type Floor,
  type FloorImage,
  type Point,
} from "@homeradar/core";
import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import { Circle, G, Line, Text as SvgText } from "react-native-svg";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { LengthInput } from "@/components/LengthInput";
import { Txt } from "@/components/Txt";
import { fontFamily } from "@/theme";
import { EditorCanvas, type CanvasPointer } from "./EditorCanvas";
import { EditorLayout, editorStyles, errorMessage, type StepContext } from "./ui";

type ImageFloor = Floor & { image: FloorImage };

function defaultPins(image: FloorImage): [Point, Point] {
  return [
    { x: image.widthPx * 0.25, y: image.heightPx * 0.5 },
    { x: image.widthPx * 0.75, y: image.heightPx * 0.5 },
  ];
}

const PIN_HIT_PX = 32;

/**
 * Setting the scale of a picture: drag two pins onto the ends of a wall you
 * know and type its length. Pins are kept in picture pixels, so they stay put
 * when the scale changes.
 */
export function ScaleStep({ ctx, onDone, footer }: { ctx: StepContext; onDone(): void; footer: ReactNode }) {
  const floor = ctx.floor as ImageFloor;
  const image = floor.image;
  const [pins, setPins] = useState<[Point, Point]>(() => defaultPins(image));
  const [dragPin, setDragPin] = useState<0 | 1 | null>(null);
  // Touches can arrive faster than React re-renders: keep the live values in refs.
  const dragRef = useRef<0 | 1 | null>(null);
  const pinsRef = useRef(pins);
  pinsRef.current = pins;
  const [lengthMm, setLengthMm] = useState(Number.NaN);
  const [error, setError] = useState<string | null>(null);

  const toMm = (p: Point): Point => ({ x: p.x * image.mmPerPx, y: p.y * image.mmPerPx });
  const toPx = (p: Point): Point => ({
    x: clamp(p.x / image.mmPerPx, 0, image.widthPx),
    y: clamp(p.y / image.mmPerPx, 0, image.heightPx),
  });

  const onPointer = (e: CanvasPointer): boolean | void => {
    const current = pinsRef.current;
    const update = (index: 0 | 1, at: Point) => {
      const next: [Point, Point] = [...current];
      next[index] = at;
      pinsRef.current = next;
      setPins(next);
    };
    if (e.phase === "down") {
      const d = current.map((p) => distance(toMm(p), e.point) / e.k);
      const nearest: 0 | 1 = d[0]! <= d[1]! ? 0 : 1;
      if (d[nearest]! > PIN_HIT_PX) return false;
      dragRef.current = nearest;
      setDragPin(nearest);
      return true;
    }
    if (e.phase === "move" && dragRef.current !== null) {
      update(dragRef.current, toPx(e.point));
    } else if (e.phase === "up" || e.phase === "cancel") {
      dragRef.current = null;
      setDragPin(null);
    } else if (e.phase === "tap") {
      // A tap away from both pins moves the nearer one there.
      const at = toPx(e.point);
      update(distance(current[0], at) <= distance(current[1], at) ? 0 : 1, at);
    }
  };

  const pinPx = distance(pins[0], pins[1]);
  const preview = Number.isFinite(lengthMm) && lengthMm > 0 && pinPx >= MIN_CALIBRATION_PX ? lengthMm / pinPx : null;

  const apply = async () => {
    try {
      const mmPerPx = calibrateScale(pins[0], pins[1], lengthMm);
      setError(null);
      await ctx.save(rescaleFloor(floor, mmPerPx));
      onDone();
    } catch (e) {
      setError(errorMessage(e, "Couldn't set the scale."));
    }
  };

  const overlay = (k: number) => {
    const [a, b] = pins.map(toMm) as [Point, Point];
    const label = preview ? formatLength(pinPx * preview, ctx.units, { compact: true }) : `${Math.round(pinPx)} px`;
    return (
      <G>
        <Line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={colors.accent} strokeWidth={3 * k} strokeLinecap="round" />
        {[a, b].map((p, i) => (
          <G key={i}>
            <Circle
              cx={p.x}
              cy={p.y}
              r={13 * k}
              fill={withAlpha(colors.accent, dragPin === i ? 0.4 : 0.22)}
              stroke={colors.accent}
              strokeWidth={2.5 * k}
            />
            <Circle cx={p.x} cy={p.y} r={2.5 * k} fill={colors.text} />
          </G>
        ))}
        <SvgText
          x={(a.x + b.x) / 2}
          y={(a.y + b.y) / 2 - 14 * k}
          fontSize={13 * k}
          fontFamily={fontFamily.bodySemiBold}
          fill={colors.accent}
          textAnchor="middle"
        >
          {label}
        </SvgText>
      </G>
    );
  };

  return (
    <EditorLayout
      tabs={ctx.tabs}
      error={error}
      canvas={
        <EditorCanvas
          floor={floor}
          width={ctx.canvas.width}
          height={ctx.canvas.height}
          units={ctx.units}
          darken={ctx.darken}
          dimRooms
          onPointer={onPointer}
          renderOverlay={overlay}
          accessibilityLabel="Floor plan. Drag the two pins onto the ends of a wall you know."
          testID="plan-canvas"
        />
      }
    >
      <Card>
        <Txt variant="heading">Set the scale</Txt>
        <Txt muted>
          Drag the two pins onto both ends of one wall whose length you know (an outside wall is easiest), then type its
          length. Pinch or use + to zoom in for accuracy.
        </Txt>
        <View style={editorStyles.fieldRow}>
          <LengthInput units={ctx.units} onChangeMm={setLengthMm} label="Wall length" onSubmit={apply} testID="wall-length" />
          <Button label="Set scale" onPress={apply} compact testID="set-scale" />
        </View>
        {preview ? (
          <Txt variant="caption">
            That makes this floor about {formatSize(image.widthPx * preview, image.heightPx * preview, ctx.units, { round: "foot" })}.
          </Txt>
        ) : null}
        {image.calibrated ? (
          <Txt variant="caption">
            Current size: {formatSize(floor.widthMm, floor.heightMm, ctx.units)}. Setting the scale again keeps your rooms
            over the same part of the picture.
          </Txt>
        ) : null}
      </Card>
      {footer}
    </EditorLayout>
  );
}

