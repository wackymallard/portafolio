'use client';
// A still frame of a drive. Sample drives are rendered from the road scene a
// little before one of their turns; uploads use the frame saved when posting.

import { useEffect, useRef } from 'react';
import { ALL_LAYERS, HUD_H, HUD_W, HudRenderer } from '@/lib/hud/render';
import { stateAt, timeAtDistance } from '@/lib/hud/track';
import { sampleTrackFor } from '@/lib/data/tracks';
import type { Drive, Gem } from '@/lib/data/types';

const cache = new Map<string, string>();
let scratch: HTMLCanvasElement | null = null;

export function renderSampleFrame(drive: Drive, gem: Gem): string {
  const hit = cache.get(drive.id);
  if (hit) return hit;
  const tr = sampleTrackFor(drive, gem);
  const turns = tr.steps.filter((s) => s.type !== 'arrive');
  const lead = 45 + (drive.id.charCodeAt(drive.id.length - 1) % 7) * 15; // vary the distance to the turn
  const target = turns.length ? turns[Math.floor(turns.length / 2)].s - lead : tr.length - 80;
  const t = timeAtDistance(tr, Math.max(0, target));
  scratch ??= document.createElement('canvas');
  scratch.width = HUD_W; scratch.height = HUD_H;
  new HudRenderer(scratch.getContext('2d')!, { units: 'metric', horizon: 0.46, layers: ALL_LAYERS }).draw(tr, stateAt(tr, t));
  const small = document.createElement('canvas');
  small.width = 480; small.height = 270;
  small.getContext('2d')!.drawImage(scratch, 0, 0, 480, 270);
  const url = small.toDataURL('image/jpeg', 0.72);
  cache.set(drive.id, url);
  return url;
}

export default function DriveThumb({ drive, gem }: { drive: Drive; gem: Gem }) {
  const imgRef = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!imgRef.current) return;
    if (drive.thumbnail) { imgRef.current.src = drive.thumbnail; return; }
    if (drive.source.kind === 'sample') imgRef.current.src = renderSampleFrame(drive, gem);
  }, [drive, gem]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={imgRef} alt="" />;
}
