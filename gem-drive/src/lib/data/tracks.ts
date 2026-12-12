// Getting the GPS track for a drive. Sample drives are generated from the
// sample city; uploaded drives are loaded from browser storage.

import { useEffect, useState } from 'react';
import { CITY_REF, routeToSpot } from '../city/city';
import { Track, buildTrackFromRoute } from '../hud/track';
import { xyToLL } from '../geo';
import { muxPlaybackUrl } from '@/lib/mux/client';
import { getBlob } from './blobs';
import type { Drive, Gem } from './types';

const cache = new Map<string, Track>();

export function sampleTrackFor(drive: Drive, gem: Gem): Track {
  if (drive.source.kind !== 'sample' || !gem.spot) throw new Error('Not a sample drive');
  const hit = cache.get(drive.id);
  if (hit) return hit;
  const { corners, segments } = routeToSpot(drive.source.from, gem.spot);
  const day = new Date(drive.createdAt);
  const h = drive.source.startHour;
  day.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
  const tr = buildTrackFromRoute(corners, segments, {
    name: drive.title,
    destination: gem.name,
    ref: CITY_REF,
    startTime: day.getTime(),
    driverFactor: drive.source.driverFactor,
  });
  cache.set(drive.id, tr);
  return tr;
}

export async function loadTrack(drive: Drive, gem: Gem): Promise<Track> {
  if (drive.source.kind === 'sample') return sampleTrackFor(drive, gem);
  const hit = cache.get(drive.id);
  if (hit) return hit;
  const tr = await getBlob<Track>(drive.source.trackKey);
  if (!tr) throw new Error('This drive’s GPS track is not stored in this browser.');
  const withName = { ...tr, destination: gem.name };
  cache.set(drive.id, withName);
  return withName;
}

export function useTrack(drive: Drive | undefined, gem: Gem | undefined) {
  const [state, setState] = useState<{ id?: string; track: Track | null; error: string | null }>({ track: null, error: null });
  useEffect(() => {
    if (!drive || !gem) return;
    let alive = true;
    loadTrack(drive, gem)
      .then((track) => alive && setState({ id: drive.id, track, error: null }))
      .catch((e: Error) => alive && setState({ id: drive.id, track: null, error: e.message }));
    return () => { alive = false; };
  }, [drive, gem]);
  return state.id === drive?.id ? state : { track: null, error: null };
}

export function useVideoUrl(drive: Drive | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const key = drive?.source.kind === 'upload' ? drive.source.videoKey : null;
  const playbackId = drive?.source.kind === 'upload' ? drive.source.mux?.playbackId : undefined;
  useEffect(() => {
    if (playbackId) {
      let alive = true;
      setUrl(null);
      muxPlaybackUrl(playbackId).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
      return () => { alive = false; };
    }
    if (!key) { setUrl(null); return; }
    let objectUrl: string | null = null;
    let alive = true;
    getBlob<Blob>(key).then((blob) => {
      if (!alive || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [key, playbackId]);
  return url;
}

/** Route coordinates as [lon, lat] for the map. */
export function trackCoords(tr: Track, stepMetres = 6): [number, number][] {
  const out: [number, number][] = [];
  let next = 0;
  for (const p of tr.path) {
    if (p.s < next && p !== tr.path[tr.path.length - 1]) continue;
    const ll = xyToLL(p.x, p.y, tr.ref);
    out.push([ll.lon, ll.lat]);
    next = p.s + stepMetres;
  }
  return out;
}
