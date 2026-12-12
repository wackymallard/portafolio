'use client';
// Map of the city with gem pins and optional drive routes, using MapLibre.
// The sample city is drawn from our own street data, so it works offline;
// for real cities, add a tile basemap (e.g. OpenFreeMap or MapTiler) to STYLE.

import { useEffect, useRef } from 'react';
import type { GeoJSONSource, Map as MLMap, Marker, StyleSpecification } from 'maplibre-gl';
import { cityBounds, cityGeoJSON } from '@/lib/city/city';
import { categoryInfo, type Gem } from '@/lib/data/types';

export type MapRoute = { id: string; coords: [number, number][]; color?: string; faded?: boolean };

type Props = {
  gems: Gem[];
  routes?: MapRoute[];
  selectedId?: string | null;
  onSelect?: (gemId: string | null) => void;
  /** 'city' fits the sample city, 'content' fits the gems and routes shown. */
  fit?: 'city' | 'content';
  className?: string;
  style?: React.CSSProperties;
  interactive?: boolean;
};

const city = cityGeoJSON();
const emptyFC = { type: 'FeatureCollection' as const, features: [] };

const STYLE: StyleSpecification = {
  version: 8,
  sources: {
    water: { type: 'geojson', data: city.water },
    parks: { type: 'geojson', data: city.parks },
    streets: { type: 'geojson', data: city.streets },
    routes: { type: 'geojson', data: emptyFC },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#1b2633' } },
    { id: 'water', type: 'fill', source: 'water', paint: { 'fill-color': '#12324a' } },
    { id: 'parks', type: 'fill', source: 'parks', paint: { 'fill-color': '#1d3a2b' } },
    {
      id: 'streets-casing', type: 'line', source: 'streets',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#0e151d', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 3, 17, 18] },
    },
    {
      id: 'streets', type: 'line', source: 'streets',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'kind'], 'blvd', '#6a7f96', '#3b4b5d'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, ['match', ['get', 'kind'], 'blvd', 2.5, 1.5], 17, ['match', ['get', 'kind'], 'blvd', 14, 10]],
      },
    },
    {
      id: 'routes-casing', type: 'line', source: 'routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#06324a', 'line-width': 8, 'line-opacity': ['case', ['get', 'faded'], 0.4, 1] },
    },
    {
      id: 'routes', type: 'line', source: 'routes',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['coalesce', ['get', 'color'], '#35d6ff'], 'line-width': 4, 'line-opacity': ['case', ['get', 'faded'], 0.4, 1] },
    },
  ],
};

export default function CityMap({ gems, routes = [], selectedId = null, onSelect, fit = 'city', className = 'map', style, interactive = true }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markers = useRef<Marker[]>([]);
  const readyRef = useRef(false);
  const latest = useRef({ gems, routes, selectedId, onSelect, fit });
  latest.current = { gems, routes, selectedId, onSelect, fit };

  const sync = async () => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const ml = await import('maplibre-gl');
    const { gems: gs, routes: rs, selectedId: sel, onSelect: cb } = latest.current;

    (map.getSource('routes') as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: rs.map((r) => ({
        type: 'Feature', properties: { id: r.id, color: r.color ?? null, faded: !!r.faded },
        geometry: { type: 'LineString', coordinates: r.coords },
      })),
    });

    markers.current.forEach((m) => m.remove());
    markers.current = gs.map((g) => {
      const info = categoryInfo(g.category);
      const node = document.createElement('div');
      node.className = `pin${g.id === sel ? ' sel' : ''}`;
      node.style.background = info.color;
      node.title = g.name;
      node.innerHTML = `<span>${info.icon}</span>`;
      node.addEventListener('click', (e) => { e.stopPropagation(); cb?.(g.id); });
      return new ml.Marker({ element: node, anchor: 'bottom' }).setLngLat([g.location.lon, g.location.lat]).addTo(map);
    });
  };

  const fitView = async (animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const { gems: gs, routes: rs, fit: f } = latest.current;
    if (f === 'city') { map.fitBounds(cityBounds(), { padding: 20, animate }); return; }
    const pts: [number, number][] = [...gs.map((g) => [g.location.lon, g.location.lat] as [number, number]), ...rs.flatMap((r) => r.coords)];
    if (!pts.length) { map.fitBounds(cityBounds(), { padding: 20, animate }); return; }
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    const pad = 0.0008;
    map.fitBounds([[Math.min(...lons) - pad, Math.min(...lats) - pad], [Math.max(...lons) + pad, Math.max(...lats) + pad]], { padding: 40, animate, maxZoom: 16.5 });
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ml = await import('maplibre-gl');
      if (cancelled || !el.current) return;
      // Served from /public (copied by scripts/copy-maplibre-worker.mjs).
      ml.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
      const map = new ml.Map({
        container: el.current, style: STYLE, bounds: cityBounds(), fitBoundsOptions: { padding: 20 },
        attributionControl: false, interactive, dragRotate: false, pitchWithRotate: false,
      });
      mapRef.current = map;
      if (interactive) map.addControl(new ml.NavigationControl({ showCompass: false }), 'bottom-right');
      map.on('click', () => latest.current.onSelect?.(null));
      map.on('load', () => {
        readyRef.current = true;
        fitView(false);
        sync();
      });
    })();
    return () => {
      cancelled = true;
      markers.current.forEach((m) => m.remove());
      mapRef.current?.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const routeKey = routes.map((r) => `${r.id}:${r.coords.length}:${r.faded}`).join('|');
  const gemKey = gems.map((g) => g.id).join('|');
  useEffect(() => { sync(); }, [routeKey, gemKey, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { fitView(true); }, [routeKey, gemKey, fit]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className={className} style={style} />;
}
