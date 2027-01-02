import Ionicons from "@expo/vector-icons/Ionicons";
import {
  clamp,
  colors,
  darkPlanColorMatrix,
  formatLength,
  formatSize,
  gridStepsMm,
  isAxisAlignedRect,
  MM_PER_FOOT,
  polygonBounds,
  visualCentre,
  withAlpha,
  type Floor,
  type Point,
  type Room,
  type UnitSystem,
} from "@homeradar/core";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent } from "react-native";
import Svg, { Defs, FeColorMatrix, Filter, G, Image as SvgImage, Line, Polygon, Rect, Text as SvgText } from "react-native-svg";
import { Txt } from "@/components/Txt";
import { SRGB } from "@/map/svgFilters";
import { fontFamily } from "@/theme";

/**
 * The plan editor's drawing surface. Everything inside is in floor
 * millimetres; the view (pan and zoom) only changes the SVG viewBox. One
 * finger draws or drags whatever the screen asks for (see onPointer) and pans
 * otherwise; two fingers pinch to zoom and pan.
 */

export interface CanvasPointer {
  phase: "down" | "move" | "up" | "tap" | "cancel";
  /** Where the finger is, in floor millimetres. */
  point: Point;
  /** Millimetres per screen pixel right now, for hit sizes. */
  k: number;
}

export interface EditorCanvasProps {
  floor: Floor;
  width: number;
  height: number;
  units: UnitSystem;
  /** Dark-adapt the plan picture. */
  darken: boolean;
  selectedRoomId?: string | null;
  /** Fade the rooms (while setting the scale). */
  dimRooms?: boolean;
  /** Show each rectangular room's size under its name. */
  showSizes?: boolean;
  /**
   * Touches, in floor millimetres. Return true from "down" to take the drag
   * (then "move" and "up" follow); otherwise a one-finger drag pans the view
   * and a short touch arrives as "tap".
   */
  onPointer?(event: CanvasPointer): boolean | void;
  /** Extra drawing on top of the rooms, in millimetres; k is mm per screen pixel. */
  renderOverlay?(k: number): ReactNode;
  accessibilityLabel: string;
  testID?: string;
}

interface ViewBox {
  x0: number;
  y0: number;
  /** Millimetres per screen pixel. */
  k: number;
}

const TAP_SLOP_PX = 8;
const MAX_ZOOM_IN = 16;

function fitView(floor: Floor, width: number, height: number): ViewBox {
  const k = Math.max(floor.widthMm / Math.max(width, 1), floor.heightMm / Math.max(height, 1)) * 1.08;
  return { k, x0: (floor.widthMm - width * k) / 2, y0: (floor.heightMm - height * k) / 2 };
}

/** A scale bar a sensible length for the zoom: 1, 2, 5, 10… ft or 0.5, 1, 2, 5… m. */
function scaleBar(k: number, units: UnitSystem): { mm: number; label: string } {
  const steps =
    units === "imperial" ? [1, 2, 5, 10, 20, 50, 100, 200].map((f) => f * MM_PER_FOOT) : [0.25, 0.5, 1, 2, 5, 10, 20, 50].map((m) => m * 1000);
  const mm = steps.find((s) => s / k >= 48) ?? steps[steps.length - 1]!;
  return { mm, label: formatLength(mm, units, units === "imperial" ? { round: "foot" } : { digits: mm < 1000 ? 2 : 0 }) };
}

function touchPoints(evt: GestureResponderEvent): Point[] {
  return (evt.nativeEvent.touches ?? []).map((t) => ({ x: t.pageX, y: t.pageY }));
}

export function EditorCanvas(props: EditorCanvasProps) {
  const { floor, width, height, units, selectedRoomId, dimRooms, showSizes } = props;
  const [view, setView] = useState<ViewBox>(() => fitView(floor, width, height));
  const fitK = useMemo(() => fitView(floor, width, height).k, [floor.widthMm, floor.heightMm, width, height]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new floor size or canvas size: show the whole floor again.
  useEffect(() => {
    setView(fitView(floor, width, height));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor.id, floor.widthMm, floor.heightMm, width, height]);

  const latest = useRef({ props, view, fitK });
  latest.current = { props, view, fitK };

  const gesture = useRef<{
    mode: "idle" | "pending" | "capture" | "pan" | "pinch" | "done";
    offset: Point;
    start: Point;
    last: Point;
    startView: ViewBox;
    pinch: { d0: number; mm: Point; k0: number } | null;
  }>({ mode: "idle", offset: { x: 0, y: 0 }, start: { x: 0, y: 0 }, last: { x: 0, y: 0 }, startView: view, pinch: null });

  const toMm = (local: Point, v: ViewBox = latest.current.view): Point => ({ x: v.x0 + local.x * v.k, y: v.y0 + local.y * v.k });

  const clampK = (k: number) => clamp(k, latest.current.fitK / MAX_ZOOM_IN, latest.current.fitK * 1.6);

  const send = (phase: CanvasPointer["phase"], local: Point): boolean | void =>
    latest.current.props.onPointer?.({ phase, point: toMm(local), k: latest.current.view.k });

  const startPinch = (pages: Point[]) => {
    const g = gesture.current;
    const [a, b] = pages as [Point, Point];
    const mid = { x: (a.x + b.x) / 2 - g.offset.x, y: (a.y + b.y) / 2 - g.offset.y };
    g.mode = "pinch";
    g.pinch = { d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mm: toMm(mid), k0: latest.current.view.k };
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          const g = gesture.current;
          const { locationX, locationY, pageX, pageY } = evt.nativeEvent;
          g.offset = { x: pageX - locationX, y: pageY - locationY };
          g.start = { x: locationX, y: locationY };
          g.last = g.start;
          g.startView = latest.current.view;
          g.pinch = null;
          const pages = touchPoints(evt);
          if (pages.length >= 2) {
            startPinch(pages);
            return;
          }
          g.mode = send("down", g.start) === true ? "capture" : "pending";
        },
        onPanResponderMove: (evt, state) => {
          const g = gesture.current;
          const pages = touchPoints(evt);
          if (pages.length >= 2) {
            if (g.mode === "capture") send("cancel", g.last);
            if (g.mode !== "pinch") {
              startPinch(pages);
              return;
            }
            const [a, b] = pages as [Point, Point];
            const pinch = g.pinch!;
            const k = clampK((pinch.k0 * pinch.d0) / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
            const mid = { x: (a.x + b.x) / 2 - g.offset.x, y: (a.y + b.y) / 2 - g.offset.y };
            // Keep the spot that started under the fingers under them.
            setView({ k, x0: pinch.mm.x - mid.x * k, y0: pinch.mm.y - mid.y * k });
            return;
          }
          if (g.mode === "pinch" || g.mode === "done") {
            g.mode = "done";
            return;
          }
          const local = { x: evt.nativeEvent.pageX - g.offset.x, y: evt.nativeEvent.pageY - g.offset.y };
          g.last = local;
          if (g.mode === "capture") {
            send("move", local);
            return;
          }
          if (g.mode === "pending" && Math.hypot(state.dx, state.dy) > TAP_SLOP_PX) g.mode = "pan";
          if (g.mode === "pan") {
            const v = g.startView;
            setView({ k: v.k, x0: v.x0 - state.dx * v.k, y0: v.y0 - state.dy * v.k });
          }
        },
        onPanResponderRelease: () => {
          const g = gesture.current;
          if (g.mode === "capture") send("up", g.last);
          else if (g.mode === "pending") send("tap", g.start);
          g.mode = "idle";
        },
        onPanResponderTerminate: () => {
          const g = gesture.current;
          if (g.mode === "capture") send("cancel", g.last);
          g.mode = "idle";
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const zoom = useCallback(
    (factor: number) =>
      setView((v) => {
        const k = clampK(v.k / factor);
        const centre = { x: v.x0 + (width * v.k) / 2, y: v.y0 + (height * v.k) / 2 };
        return { k, x0: centre.x - (width * k) / 2, y0: centre.y - (height * k) / 2 };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, height],
  );

  const matrix = useMemo(() => darkPlanColorMatrix().join(" "), []);
  const k = view.k;
  const grid = gridStepsMm(units);
  const bar = scaleBar(k, units);

  const gridLines: ReactNode[] = [];
  if (floor.drawn && !floor.image) {
    const showMinor = grid.minor / k >= 7;
    for (const axis of ["x", "y"] as const) {
      const extent = axis === "x" ? floor.widthMm : floor.heightMm;
      const step = showMinor ? grid.minor : grid.major;
      for (let i = 1, at = step; at < extent - 1; i++, at = i * step) {
        const major = Math.abs(at / grid.major - Math.round(at / grid.major)) < 1e-6;
        gridLines.push(
          <Line
            key={`${axis}${i}`}
            x1={axis === "x" ? at : 0}
            y1={axis === "x" ? 0 : at}
            x2={axis === "x" ? at : floor.widthMm}
            y2={axis === "x" ? floor.heightMm : at}
            stroke={major ? withAlpha(colors.muted, 0.32) : withAlpha(colors.wall, 0.55)}
            strokeWidth={k}
          />,
        );
      }
    }
  }

  const roomShape = (room: Room) => {
    const selected = room.id === selectedRoomId;
    const points = room.polygon.map((p) => `${p.x},${p.y}`).join(" ");
    return (
      <Polygon
        key={room.id}
        points={points}
        fill={withAlpha(selected ? colors.accent : colors.unknown, selected ? 0.2 : 0.07)}
        stroke={selected ? colors.accent : floor.image ? colors.muted : colors.text}
        strokeWidth={(selected ? 2.5 : floor.image ? 1.5 : 2.5) * k}
        strokeLinejoin="round"
      />
    );
  };

  const roomLabel = (room: Room) => {
    const selected = room.id === selectedRoomId;
    const c = visualCentre(room.polygon);
    const b = polygonBounds(room.polygon);
    const size = showSizes && isAxisAlignedRect(room.polygon) ? formatSize(b.width, b.height, units, { compact: true }) : null;
    return (
      <G key={`${room.id}-label`}>
        <SvgText
          x={c.x}
          y={c.y - (size ? 2 : -4) * k}
          fontSize={12 * k}
          fontFamily={fontFamily.bodySemiBold}
          fill={selected ? colors.accent : colors.text}
          textAnchor="middle"
        >
          {room.name}
        </SvgText>
        {size ? (
          <SvgText x={c.x} y={c.y + 12 * k} fontSize={10.5 * k} fontFamily={fontFamily.body} fill={colors.muted} textAnchor="middle">
            {size}
          </SvgText>
        ) : null}
      </G>
    );
  };

  return (
    <View style={[styles.wrap, { width, height }]}>
      <Svg
        width={width}
        height={height}
        viewBox={`${view.x0} ${view.y0} ${width * k} ${height * k}`}
        preserveAspectRatio="xMinYMin meet"
        pointerEvents="none"
      >
        <Defs>
          <Filter id="dark-plan-editor" x="0" y="0" width="1" height="1" {...SRGB}>
            <FeColorMatrix type="matrix" values={matrix} {...SRGB} />
          </Filter>
        </Defs>
        <Rect
          x={0}
          y={0}
          width={floor.widthMm}
          height={floor.heightMm}
          fill={floor.image ? colors.background : withAlpha(colors.card, 0.9)}
          stroke={colors.wall}
          strokeWidth={k}
          strokeDasharray={floor.image ? undefined : `${6 * k} ${4 * k}`}
        />
        {floor.image ? (
          <SvgImage
            href={floor.image.uri}
            x={0}
            y={0}
            width={floor.widthMm}
            height={floor.heightMm}
            preserveAspectRatio="none"
            filter={props.darken ? "url(#dark-plan-editor)" : undefined}
          />
        ) : null}
        {gridLines}
        <G opacity={dimRooms ? 0.4 : 1}>
          {floor.rooms.map(roomShape)}
          {floor.rooms.map(roomLabel)}
        </G>
        {props.renderOverlay?.(k)}
      </Svg>
      <View
        style={StyleSheet.absoluteFill}
        {...responder.panHandlers}
        accessible
        accessibilityLabel={props.accessibilityLabel}
        testID={props.testID}
      />
      <View style={styles.zoom} pointerEvents="box-none">
        <ZoomButton icon="add" label="Zoom in" onPress={() => zoom(1.5)} testID="zoom-in" />
        <ZoomButton icon="remove" label="Zoom out" onPress={() => zoom(1 / 1.5)} testID="zoom-out" />
        <ZoomButton icon="scan-outline" label="Show the whole floor" onPress={() => setView(fitView(floor, width, height))} testID="zoom-fit" />
      </View>
      <View style={styles.scaleBar} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[styles.scaleLine, { width: bar.mm / k }]} />
        <Txt variant="caption" style={styles.scaleText}>
          {bar.label}
        </Txt>
      </View>
    </View>
  );
}

function ZoomButton(props: { icon: "add" | "remove" | "scan-outline"; label: string; onPress(): void; testID: string }) {
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      style={({ pressed }) => [styles.zoomButton, pressed && styles.zoomPressed]}
      hitSlop={4}
      testID={props.testID}
    >
      <Ionicons name={props.icon} size={18} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: "center",
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.wall,
  },
  zoom: { position: "absolute", right: 8, top: 8, gap: 6 },
  zoomButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: withAlpha(colors.cardRaised, 0.92),
    borderWidth: 1,
    borderColor: colors.wall,
  },
  zoomPressed: { opacity: 0.7 },
  scaleBar: { position: "absolute", left: 10, bottom: 8, gap: 2 },
  scaleLine: { height: 4, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.muted },
  scaleText: { fontSize: 11 },
});
