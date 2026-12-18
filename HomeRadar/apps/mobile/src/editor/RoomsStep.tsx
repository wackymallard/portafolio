import {
  addPolygonRoom,
  areaMatchingRoomName,
  checkRoomPolygon,
  colors,
  distance,
  formatLength,
  formatSize,
  insertRoomCorner,
  isRectRoom,
  linkRoomToArea,
  MAX_ROOM_CORNERS,
  MIN_ROOM_SIDE_MM,
  moveRoom,
  moveRoomCorner,
  pointInPolygon,
  polygonBounds,
  polygonEdges,
  rectFromCorners,
  rectToPolygon,
  removeRoom,
  removeRoomCorner,
  renameRoom,
  roomAt,
  ROOM_NAME_SUGGESTIONS,
  setRectRoomSize,
  snapPoint,
  snapStepMm,
  suggestRoomName,
  withAlpha,
  type Floor,
  type HaArea,
  type Point,
  type Room,
  type SnapResult,
} from "@homeradar/core";
import { useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Circle, G, Line, Polygon, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { LengthInput } from "@/components/LengthInput";
import { Txt } from "@/components/Txt";
import { colors as themeColors, fontFamily } from "@/theme";
import { EditorCanvas, type CanvasPointer } from "./EditorCanvas";
import { Chip, EditorLayout, editorStyles, errorMessage, type StepContext } from "./ui";

type Tool = "rect" | "shape" | "select";
type Guides = Array<[Point, Point]>;

type Drag =
  | { kind: "rect"; a: Point; b: Point; guides: Guides }
  | { kind: "shape"; preview: SnapResult }
  | { kind: "corner"; roomId: string; index: number; start: Floor; guides: Guides; at: Point }
  | { kind: "move"; roomId: string; from: Point; start: Floor };

/** On-screen distances, in screen pixels (multiplied by k for millimetres). */
const SNAP_PX = 14;
const CORNER_HIT_PX = 22;
const MIDPOINT_HIT_PX = 16;
const CLOSE_SHAPE_PX = 24;
const TAP_PX = 10;

/** The Home Assistant area a room shows people from: its link, or else the area with its name. */
export function areaForRoom(room: Room, areas: HaArea[]): { area: HaArea | undefined; how: "link" | "name" | "none" } {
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

/** Where to put a wall's length label: just outside the room, beside the wall's middle. */
function edgeLabelPoint(a: Point, b: Point, polygon: readonly Point[], offset: number): Point {
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (b.y - a.y) / len, y: -(b.x - a.x) / len };
  const probe = { x: mid.x + n.x * offset * 0.3, y: mid.y + n.y * offset * 0.3 };
  const sign = pointInPolygon(probe, polygon) ? -1 : 1;
  return { x: mid.x + n.x * offset * sign, y: mid.y + n.y * offset * sign };
}

export interface RoomsStepProps {
  ctx: StepContext;
  areas: HaArea[];
  connecting: boolean;
  footer: ReactNode;
  next: ReactNode;
}

export function RoomsStep({ ctx, areas, connecting, footer, next }: RoomsStepProps) {
  const { floor, units } = ctx;
  const [tool, setToolState] = useState<Tool>(floor.rooms.length === 0 ? "rect" : "select");
  const [shape, setShape] = useState<Point[]>([]);
  const [pending, setPending] = useState<Point[] | null>(null);
  const [roomName, setRoomName] = useState("");
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [selectedCorner, setSelectedCorner] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [sizeMm, setSizeMm] = useState<{ w: number; h: number }>({ w: Number.NaN, h: Number.NaN });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState<Floor | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Touches can arrive faster than React re-renders: the live values are in refs.
  const dragRef = useRef<Drag | null>(null);
  const shapeRef = useRef(shape);
  shapeRef.current = shape;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const setDraftFloor = (f: Floor | null) => {
    draftRef.current = f;
    setDraft(f);
  };

  const shown = draft ?? floor;
  const selectedRoom = shown.rooms.find((r) => r.id === selectedRoomId);
  const gridMm = floor.drawn && !floor.image ? snapStepMm(units) : undefined;

  const snap = (raw: Point, k: number, options: { excludeRoomId?: string; extraCorners?: Point[]; alignWith?: Point[] } = {}) =>
    snapPoint(floor, raw, { toleranceMm: SNAP_PX * k, gridMm, floorEdges: !floor.image, ...options });

  const select = (roomId: string | null) => {
    setSelectedRoomId(roomId);
    setSelectedCorner(null);
    setConfirmDelete(false);
    setRenameText(floor.rooms.find((r) => r.id === roomId)?.name ?? "");
    setSizeMm({ w: Number.NaN, h: Number.NaN });
  };

  const setTool = (next: Tool) => {
    setToolState(next);
    setShape([]);
    setDrag(null);
    setError(null);
    if (next !== "select") select(null);
  };

  const askName = (polygon: Point[]) => {
    setPending(polygon);
    setRoomName(suggestRoomName(floor));
    select(null);
    setError(null);
  };

  const closeShape = (points: Point[]) => {
    try {
      askName(checkRoomPolygon(floor, points));
      setShape([]);
    } catch (e) {
      setError(errorMessage(e, "That outline can't be a room."));
    }
  };

  const addShapeCorner = (p: Point, k: number) => {
    const points = shapeRef.current;
    if (points.length >= 3 && distance(p, points[0]!) <= CLOSE_SHAPE_PX * k) return closeShape(points);
    const last = points[points.length - 1];
    if (last && distance(p, last) < 1) return;
    const nextPoints = [...points, p];
    shapeRef.current = nextPoints;
    setShape(nextPoints);
    setError(null);
    if (nextPoints.length >= MAX_ROOM_CORNERS) closeShape(nextPoints);
  };

  const onPointer = (e: CanvasPointer): boolean | void => {
    const d = dragRef.current;
    if (e.phase === "cancel") {
      setDrag(null);
      setDraftFloor(null);
      return;
    }
    if (pending) return false; // naming a room: only pan and zoom

    if (tool === "rect") {
      if (e.phase === "down") {
        const p = snap(e.point, e.k).point;
        setDrag({ kind: "rect", a: p, b: p, guides: [] });
        return true;
      }
      if (d?.kind !== "rect") return;
      if (e.phase === "move") {
        const s = snap(e.point, e.k);
        setDrag({ ...d, b: s.point, guides: s.guides });
      } else if (e.phase === "up") {
        setDrag(null);
        const rect = rectFromCorners(d.a, d.b);
        if (rect.width < TAP_PX * e.k && rect.height < TAP_PX * e.k) {
          // A tap: pick the room under the finger to edit it.
          const room = roomAt(floor, e.point);
          if (room) {
            setToolState("select");
            select(room.id);
          }
          return;
        }
        if (rect.width < MIN_ROOM_SIDE_MM || rect.height < MIN_ROOM_SIDE_MM) {
          setError(`That's smaller than ${formatLength(MIN_ROOM_SIDE_MM, units)} on a side. Drag across the whole room.`);
          return;
        }
        askName(rectToPolygon(rect));
      }
      return;
    }

    if (tool === "shape") {
      const points = shapeRef.current;
      const preview = () =>
        snap(e.point, e.k, {
          extraCorners: points,
          alignWith: points.length > 0 ? [points[points.length - 1]!, points[0]!] : [],
        });
      if (e.phase === "down") {
        setDrag({ kind: "shape", preview: preview() });
        return true;
      }
      if (d?.kind !== "shape") return;
      if (e.phase === "move") setDrag({ kind: "shape", preview: preview() });
      else if (e.phase === "up") {
        setDrag(null);
        addShapeCorner(d.preview.point, e.k);
      }
      return;
    }

    // Select and edit
    if (e.phase === "down") {
      const room = floor.rooms.find((r) => r.id === selectedRoomId);
      if (!room) return false;
      const corner = room.polygon.findIndex((p) => distance(p, e.point) <= CORNER_HIT_PX * e.k);
      if (corner >= 0) {
        setSelectedCorner(corner);
        setDrag({ kind: "corner", roomId: room.id, index: corner, start: floor, guides: [], at: room.polygon[corner]! });
        return true;
      }
      if (room.polygon.length < MAX_ROOM_CORNERS) {
        const edge = polygonEdges(room.polygon).findIndex(
          ([a, b]) => distance({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, e.point) <= MIDPOINT_HIT_PX * e.k,
        );
        if (edge >= 0) {
          const start = insertRoomCorner(floor, room.id, edge);
          setDraftFloor(start);
          setSelectedCorner(edge + 1);
          setDrag({ kind: "corner", roomId: room.id, index: edge + 1, start, guides: [], at: start.rooms.find((r) => r.id === room.id)!.polygon[edge + 1]! });
          return true;
        }
      }
      if (pointInPolygon(e.point, room.polygon)) {
        setDrag({ kind: "move", roomId: room.id, from: e.point, start: floor });
        return true;
      }
      return false;
    }
    if (e.phase === "tap") {
      select(roomAt(floor, e.point)?.id ?? null);
      return;
    }
    if (!d) return;
    if (e.phase === "move") {
      if (d.kind === "corner") {
        const polygon = d.start.rooms.find((r) => r.id === d.roomId)!.polygon;
        const n = polygon.length;
        const s = snap(e.point, e.k, {
          excludeRoomId: d.roomId,
          alignWith: [polygon[(d.index - 1 + n) % n]!, polygon[(d.index + 1) % n]!],
        });
        try {
          setDraftFloor(moveRoomCorner(d.start, d.roomId, d.index, s.point));
          setDrag({ ...d, guides: s.guides, at: s.point });
          setError(null);
        } catch (err) {
          setDrag({ ...d, guides: s.guides, at: s.point });
          setError(errorMessage(err, "A room's walls can't cross."));
        }
      } else if (d.kind === "move") {
        let dx = e.point.x - d.from.x;
        let dy = e.point.y - d.from.y;
        if (gridMm) {
          dx = Math.round(dx / gridMm) * gridMm;
          dy = Math.round(dy / gridMm) * gridMm;
        }
        setDraftFloor(moveRoom(d.start, d.roomId, dx, dy));
      }
    } else if (e.phase === "up") {
      setDrag(null);
      const result = draftRef.current;
      setDraftFloor(null);
      if (!result || result === floor) return;
      if (d.kind === "corner") {
        // The outline is tidied when saved (corners can merge): find where the dragged corner ended up.
        const polygon = result.rooms.find((r) => r.id === d.roomId)?.polygon ?? [];
        let best = -1;
        polygon.forEach((p, i) => {
          if (best < 0 || distance(p, d.at) < distance(polygon[best]!, d.at)) best = i;
        });
        setSelectedCorner(best >= 0 ? best : null);
      }
      void ctx.save(result);
    }
  };

  const addRoom = async () => {
    if (!pending) return;
    try {
      const { floor: nextFloor, room } = addPolygonRoom(floor, pending, roomName);
      await ctx.save(nextFloor);
      setPending(null);
      setError(null);
      if (tool === "shape") setShape([]);
      // Leave the new room selected so it can be adjusted straight away.
      setToolState("select");
      setSelectedRoomId(room.id);
      setRenameText(room.name);
    } catch (e) {
      setError(errorMessage(e, "Couldn't add that room."));
    }
  };

  const run = async (change: () => Floor, fallback: string) => {
    try {
      await ctx.save(change());
      setError(null);
      return true;
    } catch (e) {
      setError(errorMessage(e, fallback));
      return false;
    }
  };

  // --- drawing on the canvas -----------------------------------------------

  const label = (at: Point, text: string, k: number, key: string, color: string = colors.text) => (
    <G key={key}>
      <Rect
        x={at.x - (text.length * 3.4 + 5) * k}
        y={at.y - 8.5 * k}
        width={(text.length * 6.8 + 10) * k}
        height={17 * k}
        rx={4 * k}
        fill={withAlpha(colors.background, 0.85)}
      />
      <SvgText x={at.x} y={at.y + 4 * k} fontSize={11 * k} fontFamily={fontFamily.bodySemiBold} fill={color} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );

  const guideLines = (guides: Guides, k: number) =>
    guides.map(([a, b], i) => (
      <Line
        key={`guide-${i}`}
        x1={a.x}
        y1={a.y}
        x2={b.x}
        y2={b.y}
        stroke={withAlpha(colors.accent, 0.8)}
        strokeWidth={1.2 * k}
        strokeDasharray={`${4 * k} ${3 * k}`}
      />
    ));

  const overlay = (k: number) => {
    const parts: ReactNode[] = [];
    const len = (mm: number) => formatLength(mm, units, { compact: true });

    if (pending) {
      parts.push(
        <Polygon
          key="pending"
          points={pending.map((p) => `${p.x},${p.y}`).join(" ")}
          fill={withAlpha(colors.accent, 0.18)}
          stroke={colors.accent}
          strokeWidth={2 * k}
          strokeDasharray={`${6 * k} ${4 * k}`}
        />,
      );
    }

    if (drag?.kind === "rect") {
      const r = rectFromCorners(drag.a, drag.b);
      parts.push(
        <Rect
          key="draft-rect"
          x={r.x}
          y={r.y}
          width={r.width}
          height={r.height}
          fill={withAlpha(colors.accent, 0.18)}
          stroke={colors.accent}
          strokeWidth={2 * k}
          strokeDasharray={`${6 * k} ${4 * k}`}
        />,
        ...guideLines(drag.guides, k),
      );
      if (r.width > 0) parts.push(label({ x: r.x + r.width / 2, y: r.y - 14 * k }, len(r.width), k, "rect-w", colors.accent));
      if (r.height > 0) parts.push(label({ x: r.x + r.width + 26 * k, y: r.y + r.height / 2 }, len(r.height), k, "rect-h", colors.accent));
    }

    if (tool === "shape" && (shape.length > 0 || drag?.kind === "shape")) {
      const preview = drag?.kind === "shape" ? drag.preview.point : null;
      const line = preview ? [...shape, preview] : shape;
      parts.push(
        <Polyline
          key="shape-line"
          points={line.map((p) => `${p.x},${p.y}`).join(" ")}
          fill="none"
          stroke={colors.accent}
          strokeWidth={2 * k}
          strokeLinejoin="round"
        />,
      );
      shape.forEach((p, i) =>
        parts.push(
          <Circle
            key={`shape-${i}`}
            cx={p.x}
            cy={p.y}
            r={(i === 0 && shape.length >= 3 ? 9 : 5) * k}
            fill={i === 0 && shape.length >= 3 ? withAlpha(colors.accent, 0.3) : colors.accent}
            stroke={colors.accent}
            strokeWidth={2 * k}
          />,
        ),
      );
      if (preview) {
        parts.push(<Circle key="shape-preview" cx={preview.x} cy={preview.y} r={6 * k} fill={colors.text} stroke={colors.accent} strokeWidth={2 * k} />);
        if (drag?.kind === "shape") parts.push(...guideLines(drag.preview.guides, k));
        const last = shape[shape.length - 1];
        if (last && distance(last, preview) > 1) {
          parts.push(label({ x: (last.x + preview.x) / 2, y: (last.y + preview.y) / 2 - 14 * k }, len(distance(last, preview)), k, "seg", colors.accent));
        }
      }
    }

    if (tool === "select" && selectedRoom) {
      const polygon = selectedRoom.polygon;
      polygonEdges(polygon).forEach(([a, b], i) => {
        const at = edgeLabelPoint(a, b, polygon, 16 * k);
        if (distance(a, b) / k > 56) parts.push(label(at, len(distance(a, b)), k, `edge-${i}`));
        if (polygon.length < MAX_ROOM_CORNERS) {
          const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          parts.push(
            <G key={`mid-${i}`}>
              <Circle cx={m.x} cy={m.y} r={7 * k} fill={withAlpha(colors.background, 0.9)} stroke={colors.accent} strokeWidth={1.2 * k} />
              <Line x1={m.x - 3.5 * k} y1={m.y} x2={m.x + 3.5 * k} y2={m.y} stroke={colors.accent} strokeWidth={1.4 * k} />
              <Line x1={m.x} y1={m.y - 3.5 * k} x2={m.x} y2={m.y + 3.5 * k} stroke={colors.accent} strokeWidth={1.4 * k} />
            </G>,
          );
        }
      });
      polygon.forEach((p, i) =>
        parts.push(
          <Circle
            key={`corner-${i}`}
            cx={p.x}
            cy={p.y}
            r={8 * k}
            fill={i === selectedCorner ? colors.accent : colors.background}
            stroke={colors.accent}
            strokeWidth={2.5 * k}
          />,
        ),
      );
      if (drag?.kind === "corner") parts.push(...guideLines(drag.guides, k));
    }
    return <G>{parts}</G>;
  };

  // --- controls --------------------------------------------------------------

  const usedAreaIds = new Set(floor.rooms.map((r) => areaForRoom(r, areas).area?.id).filter(Boolean));
  const suggestionPool = areas.length > 0 ? areas.filter((a) => !usedAreaIds.has(a.id)).map((a) => a.name) : [...ROOM_NAME_SUGGESTIONS];
  const suggestions = suggestionPool
    .filter((name) => !floor.rooms.some((r) => r.name.toLowerCase() === name.toLowerCase()))
    .slice(0, areas.length > 0 ? 12 : 6);

  const hint: Record<Tool, string> = {
    rect: "Drag from one corner of a room to the opposite corner. Corners stick to nearby walls and corners. Two fingers move the plan.",
    shape: "Tap each corner of the room in turn (drag to fine-tune before letting go), then tap the first corner again to finish.",
    select: "Tap a room to change it: drag its corners, tap + on a wall to add a corner there, or drag inside it to move it.",
  };

  const roomSize = (room: Room) => {
    const b = polygonBounds(room.polygon);
    return isRectRoom(room) ? formatSize(b.width, b.height, units) : `${room.polygon.length} corners, ${formatSize(b.width, b.height, units)} overall`;
  };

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
          selectedRoomId={selectedRoomId}
          showSizes={Boolean(floor.drawn)}
          onPointer={onPointer}
          renderOverlay={overlay}
          accessibilityLabel={`Floor plan with ${floor.rooms.length} rooms. ${hint[tool]}`}
          testID="plan-canvas"
        />
      }
    >
      {!pending ? (
        <View style={editorStyles.chips} accessibilityRole="radiogroup">
          <Chip label="Rectangle" role="radio" selected={tool === "rect"} onPress={() => setTool("rect")} testID="tool-rect" />
          <Chip label="Any shape" role="radio" selected={tool === "shape"} onPress={() => setTool("shape")} testID="tool-shape" />
          <Chip label="Select and edit" role="radio" selected={tool === "select"} onPress={() => setTool("select")} testID="tool-select" />
        </View>
      ) : null}

      {!pending && !(tool === "select" && selectedRoom) ? <Txt muted>{hint[tool]}</Txt> : null}

      {tool === "shape" && shape.length > 0 && !pending ? (
        <View style={editorStyles.buttonRow}>
          <Txt variant="label">{shape.length === 1 ? "1 corner" : `${shape.length} corners`}</Txt>
          <Button label="Undo corner" kind="secondary" icon="arrow-undo" compact onPress={() => setShape(shape.slice(0, -1))} testID="undo-corner" />
          {shape.length >= 3 ? <Button label="Finish shape" icon="checkmark" compact onPress={() => closeShape(shape)} testID="finish-shape" /> : null}
          <Button label="Cancel" kind="ghost" compact onPress={() => setShape([])} />
        </View>
      ) : null}

      {pending ? (
        <Card>
          <Txt variant="heading">Name this room</Txt>
          <TextInput
            value={roomName}
            onChangeText={setRoomName}
            autoFocus
            placeholder="Room name"
            placeholderTextColor={themeColors.muted}
            style={editorStyles.input}
            returnKeyType="done"
            onSubmitEditing={addRoom}
            accessibilityLabel="Room name"
            testID="room-name"
          />
          <View style={editorStyles.chips}>
            {suggestions.map((name) => (
              <Chip key={name} label={name} onPress={() => setRoomName(name)} />
            ))}
          </View>
          {areas.length > 0 ? (
            <Txt variant="caption">Use the name of its Home Assistant area and people show up in it automatically.</Txt>
          ) : null}
          <View style={editorStyles.buttonRow}>
            <Button label="Add room" icon="checkmark" onPress={addRoom} compact testID="add-room" />
            <Button label="Cancel" kind="ghost" onPress={() => setPending(null)} compact />
          </View>
        </Card>
      ) : null}

      {tool === "select" && selectedRoom && !pending ? (
        <Card>
          <Txt variant="heading">{selectedRoom.name}</Txt>
          <Txt variant="caption">{roomSize(selectedRoom)}</Txt>
          <View style={editorStyles.fieldRow}>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              placeholder="Room name"
              placeholderTextColor={themeColors.muted}
              style={[editorStyles.input, { flex: 1, minWidth: 140 }]}
              returnKeyType="done"
              onSubmitEditing={() => run(() => renameRoom(floor, selectedRoom.id, renameText, areas), "Couldn't rename the room.")}
              accessibilityLabel="Room name"
              testID="rename-room"
            />
            <Button
              label="Rename"
              compact
              kind="secondary"
              onPress={() => run(() => renameRoom(floor, selectedRoom.id, renameText, areas), "Couldn't rename the room.")}
            />
          </View>

          {isRectRoom(selectedRoom) ? (
            <View style={editorStyles.block} key={`${units}-${selectedRoom.polygon.map((p) => `${p.x},${p.y}`).join(";")}`}>
              <Txt variant="label">Size</Txt>
              <View style={editorStyles.fieldRow}>
                <Txt variant="caption" style={editorStyles.fieldLabel}>
                  Width
                </Txt>
                <LengthInput
                  units={units}
                  initialMm={polygonBounds(selectedRoom.polygon).width}
                  onChangeMm={(w) => setSizeMm((s) => ({ ...s, w }))}
                  label="Room width"
                  testID="room-width"
                />
              </View>
              <View style={editorStyles.fieldRow}>
                <Txt variant="caption" style={editorStyles.fieldLabel}>
                  Depth
                </Txt>
                <LengthInput
                  units={units}
                  initialMm={polygonBounds(selectedRoom.polygon).height}
                  onChangeMm={(h) => setSizeMm((s) => ({ ...s, h }))}
                  label="Room depth"
                  testID="room-depth"
                />
              </View>
              <View style={editorStyles.buttonRow}>
                <Button
                  label="Set size"
                  compact
                  kind="secondary"
                  testID="set-room-size"
                  onPress={() => {
                    const b = polygonBounds(selectedRoom.polygon);
                    const w = Number.isNaN(sizeMm.w) ? b.width : sizeMm.w;
                    const h = Number.isNaN(sizeMm.h) ? b.height : sizeMm.h;
                    void run(() => setRectRoomSize(floor, selectedRoom.id, w, h), "Couldn't resize the room.");
                  }}
                />
                <Txt variant="caption">Keeps the top-left corner where it is.</Txt>
              </View>
            </View>
          ) : null}

          {selectedCorner !== null && selectedRoom.polygon.length > 3 ? (
            <Button
              label="Delete the selected corner"
              kind="secondary"
              icon="remove-circle-outline"
              compact
              testID="delete-corner"
              onPress={() =>
                run(() => removeRoomCorner(floor, selectedRoom.id, selectedCorner), "Couldn't remove that corner.").then(
                  (ok) => ok && setSelectedCorner(null),
                )
              }
            />
          ) : null}

          {areas.length > 0 ? (
            <View style={editorStyles.block}>
              <Txt variant="label">Home Assistant area</Txt>
              <Txt variant="caption" testID="area-caption">
                {areaCaption(selectedRoom, areas)}
              </Txt>
              <View style={editorStyles.chips} accessibilityRole="radiogroup">
                {[{ id: null, name: "By name" }, ...areas].map((area) => (
                  <Chip
                    key={area.id ?? "auto"}
                    label={area.name}
                    role="radio"
                    selected={(selectedRoom.haAreaId ?? null) === area.id}
                    onPress={() => run(() => linkRoomToArea(floor, selectedRoom.id, area.id), "Couldn't link the area.")}
                    testID={`area-${area.id ?? "auto"}`}
                  />
                ))}
              </View>
            </View>
          ) : connecting ? (
            <Txt variant="caption">Connecting to the bridge to list your Home Assistant areas…</Txt>
          ) : null}

          <View style={editorStyles.buttonRow}>
            <Button
              label={confirmDelete ? "Tap again to delete" : "Delete room"}
              kind="danger"
              icon="trash-outline"
              compact
              testID="delete-room"
              accessibilityHint="Radars placed in this room are taken off the plan too."
              onPress={() => {
                if (!confirmDelete) return setConfirmDelete(true);
                void run(() => removeRoom(floor, selectedRoom.id), "Couldn't delete the room.").then(() => select(null));
              }}
            />
            <Button label="Done" kind="ghost" compact onPress={() => select(null)} testID="room-done" />
          </View>
        </Card>
      ) : null}

      {floor.rooms.length > 0 && !pending ? (
        <Card>
          <Txt variant="heading">{floor.rooms.length === 1 ? "1 room" : `${floor.rooms.length} rooms`}</Txt>
          {floor.rooms.map((room, i) => (
            <Pressable
              key={room.id}
              onPress={() => {
                setToolState("select");
                setShape([]);
                select(room.id);
              }}
              style={[editorStyles.listRow, i > 0 && editorStyles.divider]}
              accessibilityRole="button"
              accessibilityLabel={`${room.name}, ${roomSize(room)}`}
              testID={`room-row-${room.id}`}
            >
              <Txt variant="label" color={room.id === selectedRoomId ? colors.accent : colors.text}>
                {room.name}
              </Txt>
              <Txt variant="caption" style={{ flexShrink: 1, textAlign: "right" }}>
                {roomSize(room)}
                {areas.length > 0 ? ` · ${areaForRoom(room, areas).area?.name ?? "no area"}` : ""}
              </Txt>
            </Pressable>
          ))}
        </Card>
      ) : null}

      {floor.rooms.length > 0 && !pending ? next : null}
      {footer}
    </EditorLayout>
  );
}
