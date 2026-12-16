import {
  clamp,
  colors,
  darkPlanColorMatrix,
  distance,
  mmToImagePx,
  pointInPolygon,
  polygonBounds,
  polygonCentroid,
  rectFromCorners,
  withAlpha,
  type Floor,
  type FloorImage,
  type Point,
  type Rect,
} from "@homeradar/core";
import { useMemo, useRef, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  FeColorMatrix,
  Filter,
  Image as SvgImage,
  Line,
  Polygon,
  Rect as SvgRect,
  Text as SvgText,
} from "react-native-svg";
import { fontFamily } from "@/theme";
import { SRGB } from "@/map/svgFilters";

export type CanvasMode = "scale" | "rooms";

export interface PlanCanvasProps {
  floor: Floor & { image: FloorImage };
  mode: CanvasMode;
  /** Space available; the image keeps its aspect ratio inside it. */
  maxWidth: number;
  maxHeight: number;
  /** Calibration pins, in image pixels. */
  pins: [Point, Point];
  onPinsChange(pins: [Point, Point]): void;
  /** A finished drag, in image pixels. */
  onDrawRect(rect: Rect): void;
  /** Room being named, in image pixels. */
  pendingRect: Rect | null;
  selectedRoomId: string | null;
  onSelectRoom(roomId: string | null): void;
  /** Dark-adapt the image (see the map's plan colour setting). */
  darken: boolean;
}

const PIN_HIT_PX = 36;
const TAP_SLOP_PX = 8;

/**
 * The uploaded image with rooms on top. Coordinates inside the SVG are image
 * pixels; touches are converted with `displayScale` (screen px per image px).
 * A transparent overlay takes every touch so the maths never depends on which
 * SVG element was under the finger.
 */
export function PlanCanvas(props: PlanCanvasProps) {
  const { floor, mode, maxWidth, maxHeight, pins, pendingRect, selectedRoomId } = props;
  const image = floor.image;
  const aspect = image.heightPx / image.widthPx;
  let width = maxWidth;
  let height = width * aspect;
  if (height > maxHeight) {
    height = maxHeight;
    width = height / aspect;
  }
  const displayScale = width / image.widthPx;
  const px = 1 / displayScale; // one screen pixel, in image pixels

  const [draft, setDraft] = useState<Rect | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const scaleRef = useRef(displayScale);
  scaleRef.current = displayScale;

  const gesture = useRef<{ start: Point; pin: 0 | 1 | null; pinStart: Point | null }>({
    start: { x: 0, y: 0 },
    pin: null,
    pinStart: null,
  });

  const toImage = (screen: Point): Point => {
    const s = scaleRef.current;
    const img = latest.current.floor.image;
    return {
      x: clamp(screen.x / s, 0, img.widthPx),
      y: clamp(screen.y / s, 0, img.heightPx),
    };
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const start = { x: evt.nativeEvent.locationX, y: evt.nativeEvent.locationY };
          gesture.current = { start, pin: null, pinStart: null };
          const { mode: m, pins: p } = latest.current;
          if (m === "scale") {
            const touch = toImage(start);
            const s = scaleRef.current;
            const d0 = distance(touch, p[0]) * s;
            const d1 = distance(touch, p[1]) * s;
            const pin: 0 | 1 = d0 <= d1 ? 0 : 1;
            gesture.current.pin = pin;
            if (Math.min(d0, d1) <= PIN_HIT_PX) {
              gesture.current.pinStart = p[pin];
            } else {
              // Tapping away from both pins moves the nearer one there.
              gesture.current.pinStart = touch;
              const next: [Point, Point] = [...p];
              next[pin] = touch;
              latest.current.onPinsChange(next);
            }
          }
        },
        onPanResponderMove: (_evt, g) => {
          const { mode: m, pins: p } = latest.current;
          const s = scaleRef.current;
          if (m === "scale") {
            const { pin, pinStart } = gesture.current;
            if (pin === null || !pinStart) return;
            const img = latest.current.floor.image;
            const moved = {
              x: clamp(pinStart.x + g.dx / s, 0, img.widthPx),
              y: clamp(pinStart.y + g.dy / s, 0, img.heightPx),
            };
            const next: [Point, Point] = [...p];
            next[pin] = moved;
            latest.current.onPinsChange(next);
          } else {
            const { start } = gesture.current;
            setDraft(rectFromCorners(toImage(start), toImage({ x: start.x + g.dx, y: start.y + g.dy })));
          }
        },
        onPanResponderRelease: (_evt, g) => {
          const { mode: m } = latest.current;
          if (m !== "rooms") return;
          const { start } = gesture.current;
          setDraft(null);
          if (Math.hypot(g.dx, g.dy) < TAP_SLOP_PX) {
            const at = toImage(start);
            const { floor: f } = latest.current;
            const hit = [...f.rooms]
              .reverse()
              .find((room) => pointInPolygon(at, room.polygon.map((q) => mmToImagePx(q, f.image))));
            latest.current.onSelectRoom(hit?.id ?? null);
            return;
          }
          latest.current.onDrawRect(rectFromCorners(toImage(start), toImage({ x: start.x + g.dx, y: start.y + g.dy })));
        },
        onPanResponderTerminate: () => setDraft(null),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const matrix = useMemo(() => darkPlanColorMatrix().join(" "), []);
  const shownRect = draft ?? pendingRect;
  const pinLength = distance(pins[0], pins[1]);

  return (
    <View style={[styles.wrap, { width, height }]}>
      <Svg width={width} height={height} viewBox={`0 0 ${image.widthPx} ${image.heightPx}`} pointerEvents="none">
        <Defs>
          <Filter id="dark-plan-editor" x="0" y="0" width="1" height="1" {...SRGB}>
            <FeColorMatrix type="matrix" values={matrix} {...SRGB} />
          </Filter>
        </Defs>
        <SvgImage
          href={image.uri}
          x={0}
          y={0}
          width={image.widthPx}
          height={image.heightPx}
          preserveAspectRatio="none"
          filter={props.darken ? "url(#dark-plan-editor)" : undefined}
        />

        {floor.rooms.map((room) => {
          const polygon = room.polygon.map((q) => mmToImagePx(q, image));
          const selected = room.id === selectedRoomId;
          const c = polygonCentroid(polygon);
          const top = polygonBounds(polygon).y;
          return [
            <Polygon
              key={room.id}
              points={polygon.map((q) => `${q.x},${q.y}`).join(" ")}
              fill={withAlpha(selected ? colors.accent : colors.unknown, selected ? 0.22 : 0.08)}
              stroke={selected ? colors.accent : colors.muted}
              strokeWidth={(selected ? 2.5 : 1.5) * px}
              opacity={mode === "scale" ? 0.45 : 1}
            />,
            <SvgText
              key={`${room.id}-label`}
              x={c.x}
              y={top + 16 * px}
              fontSize={12 * px}
              fontFamily={fontFamily.bodySemiBold}
              fill={selected ? colors.accent : colors.text}
              textAnchor="middle"
              opacity={mode === "scale" ? 0.45 : 1}
            >
              {room.name}
            </SvgText>,
          ];
        })}

        {mode === "rooms" && shownRect ? (
          <SvgRect
            x={shownRect.x}
            y={shownRect.y}
            width={shownRect.width}
            height={shownRect.height}
            fill={withAlpha(colors.accent, 0.18)}
            stroke={colors.accent}
            strokeWidth={2 * px}
            strokeDasharray={`${6 * px} ${4 * px}`}
          />
        ) : null}

        {mode === "scale" ? (
          <>
            <Line
              x1={pins[0].x}
              y1={pins[0].y}
              x2={pins[1].x}
              y2={pins[1].y}
              stroke={colors.accent}
              strokeWidth={3 * px}
              strokeLinecap="round"
            />
            {pins.map((p, i) => (
              <Circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={11 * px}
                fill={withAlpha(colors.accent, 0.25)}
                stroke={colors.accent}
                strokeWidth={2.5 * px}
              />
            ))}
            {pins.map((p, i) => (
              <Circle key={`dot-${i}`} cx={p.x} cy={p.y} r={2.5 * px} fill={colors.text} />
            ))}
            {pinLength > 0 ? (
              <SvgText
                x={(pins[0].x + pins[1].x) / 2}
                y={(pins[0].y + pins[1].y) / 2 - 12 * px}
                fontSize={12 * px}
                fontFamily={fontFamily.bodySemiBold}
                fill={colors.accent}
                textAnchor="middle"
              >
                {`${Math.round(pinLength)} px`}
              </SvgText>
            ) : null}
          </>
        ) : null}
      </Svg>
      <View
        style={StyleSheet.absoluteFill}
        {...responder.panHandlers}
        accessible
        accessibilityLabel={
          mode === "scale"
            ? "Floor plan. Drag the two pins onto the ends of a wall you know."
            : "Floor plan. Drag to draw a room, tap a room to select it."
        }
        testID="plan-canvas"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: "center", borderRadius: 8, overflow: "hidden", backgroundColor: colors.background },
});
