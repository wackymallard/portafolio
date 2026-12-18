import {
  colors,
  darkPlanColorMatrix,
  directionFromDeg,
  pointInPolygon,
  polygonBounds,
  ROOM_TINT_OPACITY,
  trailOpacity,
  visualCentre,
  withAlpha,
  type Floor,
  type Person,
  type Point,
  type Room,
} from "@homeradar/core";
import { memo, useMemo } from "react";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  FeColorMatrix,
  Filter,
  G,
  Image as SvgImage,
  Line,
  Polygon,
  Rect,
  Text as SvgText,
} from "react-native-svg";
import { fontFamily } from "@/theme";
import { SRGB } from "@/map/svgFilters";
import type { DisplayTrack } from "./useDisplayTracks";

const PAD_MM = 250;

/** How tall a floor's map is at a given width (the dashboard fits every floor on screen with it). */
export function floorMapHeight(floor: Pick<Floor, "widthMm" | "heightMm">, width: number): number {
  return Math.round((width * (floor.heightMm + PAD_MM * 2)) / (floor.widthMm + PAD_MM * 2));
}
const DOT_RADIUS_PX = 13;

export interface FloorMapProps {
  floor: Floor;
  tracks: DisplayTrack[];
  people: Person[];
  width: number;
  /** Turn the uploaded plan's light background dark to match the theme. */
  darkenImage?: boolean;
  dimmed?: boolean;
  /** Where each placed radar sees someone right now (raw readings, before fusing with phones). */
  radarTargets?: Point[];
}

/** Room names sit along the top of the room, clear of the centre where "phone only" markers go. */
function labelPoint(room: Room, k: number): Point {
  const c = visualCentre(room.polygon);
  const top = { x: c.x, y: polygonBounds(room.polygon).y + 17 * k };
  return pointInPolygon({ x: top.x, y: top.y - 8 * k }, room.polygon) ? top : { x: c.x, y: c.y - 22 * k };
}

const points = (polygon: { x: number; y: number }[]) => polygon.map((p) => `${p.x},${p.y}`).join(" ");

/**
 * The floor drawn in millimetres inside an SVG viewBox, scaled to `width`.
 * Sizes that should look the same on any plan (dots, text, lines) are given
 * in screen pixels and converted with `k` (millimetres per screen pixel).
 */
export const FloorMap = memo(function FloorMap({
  floor,
  tracks,
  people,
  width,
  darkenImage = true,
  dimmed,
  radarTargets = [],
}: FloorMapProps) {
  const vbW = floor.widthMm + PAD_MM * 2;
  const vbH = floor.heightMm + PAD_MM * 2;
  const height = floorMapHeight(floor, width);
  const k = vbW / Math.max(width, 1);
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const matrix = useMemo(() => darkPlanColorMatrix().join(" "), []);
  const onFloor = tracks.filter((t) => t.floorId === floor.id);

  const tintByRoom = new Map<string, string>();
  for (const track of onFloor) {
    const person = track.personId ? peopleById.get(track.personId) : undefined;
    if (person && track.roomId && !tintByRoom.has(track.roomId)) tintByRoom.set(track.roomId, person.color);
  }

  const hasImage = Boolean(floor.image);
  const now = Date.now();
  const r = DOT_RADIUS_PX * k;

  return (
    <View style={{ width, height, opacity: dimmed ? 0.6 : 1 }}>
      <Svg width={width} height={height} viewBox={`${-PAD_MM} ${-PAD_MM} ${vbW} ${vbH}`}>
        <Defs>
          <Filter id="dark-plan" x="0" y="0" width="1" height="1" {...SRGB}>
            <FeColorMatrix type="matrix" values={matrix} {...SRGB} />
          </Filter>
        </Defs>

        {floor.drawn && !floor.image ? (
          <Rect
            x={0}
            y={0}
            width={floor.widthMm}
            height={floor.heightMm}
            fill="none"
            stroke={colors.wall}
            strokeWidth={1.5 * k}
            strokeDasharray={`${6 * k} ${5 * k}`}
          />
        ) : null}

        {floor.image ? (
          <SvgImage
            href={floor.image.uri}
            x={0}
            y={0}
            width={floor.widthMm}
            height={floor.heightMm}
            preserveAspectRatio="none"
            filter={darkenImage ? "url(#dark-plan)" : undefined}
          />
        ) : null}

        {floor.rooms.map((room) => {
          const tint = tintByRoom.get(room.id);
          const fill = tint
            ? withAlpha(tint, ROOM_TINT_OPACITY + (hasImage ? 0.05 : 0))
            : hasImage
              ? "transparent"
              : colors.card;
          return (
            <Polygon
              key={room.id}
              points={points(room.polygon)}
              fill={fill}
              stroke={tint ?? colors.wall}
              strokeOpacity={tint ? 0.7 : 1}
              strokeWidth={(hasImage ? 1.5 : 4) * k}
              strokeLinejoin="round"
            />
          );
        })}

        {floor.rooms.map((room) => {
          const at = labelPoint(room, k);
          return (
            <SvgText
              key={`label-${room.id}`}
              x={at.x}
              y={at.y}
              fontSize={11 * k}
              fontFamily={fontFamily.bodyMedium}
              fill={colors.muted}
              textAnchor="middle"
            >
              {room.name}
            </SvgText>
          );
        })}

        {floor.sensors.map((sensor) => {
          // A short bar on the wall, across the way the radar faces.
          const f = directionFromDeg(sensor.pose.rotationDeg);
          const half = 6 * k;
          return (
            <Line
              key={`radar-${sensor.id}`}
              x1={sensor.pose.x + f.y * half}
              y1={sensor.pose.y - f.x * half}
              x2={sensor.pose.x - f.y * half}
              y2={sensor.pose.y + f.x * half}
              stroke={colors.muted}
              strokeWidth={4 * k}
              strokeLinecap="round"
              opacity={0.8}
            />
          );
        })}

        {radarTargets.map((t, i) => (
          <Circle
            key={`target-${i}`}
            cx={t.x}
            cy={t.y}
            r={5 * k}
            fill={withAlpha(colors.warn, 0.35)}
            stroke={colors.warn}
            strokeWidth={1.5 * k}
          />
        ))}

        {onFloor.map((track) => {
          const color = track.personId ? peopleById.get(track.personId)?.color ?? colors.unknown : colors.unknown;
          const segments = [];
          for (let i = 1; i < track.trail.length; i++) {
            const a = track.trail[i - 1]!;
            const b = track.trail[i]!;
            segments.push(
              <Line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={color}
                strokeOpacity={0.55 * trailOpacity(b, now) * track.opacity}
                strokeWidth={4 * k}
                strokeLinecap="round"
              />,
            );
          }
          return <G key={`trail-${track.id}`}>{segments}</G>;
        })}

        {onFloor.map((track) => {
          const person = track.personId ? peopleById.get(track.personId) : undefined;
          const { x, y } = track.shown;
          if (!person) {
            return (
              <G key={track.id} opacity={track.opacity}>
                <Circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill={colors.background}
                  stroke={colors.unknown}
                  strokeWidth={2 * k}
                  strokeDasharray={`${4 * k} ${3 * k}`}
                />
                <SvgText
                  x={x}
                  y={y + 4.5 * k}
                  fontSize={13 * k}
                  fontFamily={fontFamily.bodySemiBold}
                  fill={colors.unknown}
                  textAnchor="middle"
                >
                  ?
                </SvgText>
              </G>
            );
          }
          const phoneOnly = track.source === "phone";
          return (
            <G key={track.id} opacity={track.opacity}>
              {phoneOnly ? (
                <Circle
                  cx={x}
                  cy={y}
                  r={r * 1.9}
                  fill={withAlpha(person.color, 0.12)}
                  stroke={person.color}
                  strokeWidth={1.5 * k}
                  strokeDasharray={`${3 * k} ${3 * k}`}
                />
              ) : null}
              <Circle
                cx={x}
                cy={y}
                r={r}
                fill={person.color}
                stroke={colors.background}
                strokeWidth={2 * k}
                opacity={phoneOnly || track.held ? 0.85 : 1}
              />
              <SvgText
                x={x}
                y={y + 4.3 * k}
                fontSize={(person.initial.length > 1 ? 10 : 12) * k}
                fontFamily={fontFamily.bodySemiBold}
                fill={colors.onPerson}
                textAnchor="middle"
              >
                {person.initial}
              </SvgText>
              {phoneOnly ? (
                <SvgText
                  x={x}
                  y={y + r * 1.9 + 12 * k}
                  fontSize={10 * k}
                  fontFamily={fontFamily.bodyMedium}
                  fill={colors.muted}
                  textAnchor="middle"
                >
                  phone only
                </SvgText>
              ) : null}
            </G>
          );
        })}
      </Svg>
    </View>
  );
});
