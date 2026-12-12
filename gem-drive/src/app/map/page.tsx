'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import CityMap from '@/components/CityMap';
import DriveThumb from '@/components/DriveThumb';
import { distanceTo, drivesForGem, liveGems, useDB, verdictSummary } from '@/lib/data/store';
import { CATEGORIES, categoryInfo, type Category } from '@/lib/data/types';
import { distance, useUnits } from '@/lib/format';
import { sampleTrackFor, trackCoords } from '@/lib/data/tracks';

export default function MapPage() {
  const db = useDB();
  const [units] = useUnits();
  const [cat, setCat] = useState<Category | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const gems = liveGems(db).filter((g) => !cat || g.category === cat);
  const gem = sel ? gems.find((g) => g.id === sel) : undefined;
  const drives = gem ? drivesForGem(db, gem.id) : [];
  const v = gem ? verdictSummary(db, gem.id) : null;

  // Show the routes of the selected gem's drives.
  const routes = useMemo(() => drives
    .filter((d) => d.source.kind === 'sample')
    .map((d, i) => ({ id: d.id, coords: trackCoords(sampleTrackFor(d, gem!)), faded: i > 0 })), [drives, gem]);

  return (
    <main className="map-page">
      <CityMap gems={gems} routes={routes} selectedId={sel} onSelect={setSel} />
      <div className="overlay-top">
        <div className="chips">
          <button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat(null)}>All</button>
          {CATEGORIES.map((c) => (
            <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.icon} {c.label}</button>
          ))}
        </div>
      </div>
      {gem && v && (
        <div className="sheet card stack">
          <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="small muted">{categoryInfo(gem.category).icon} {categoryInfo(gem.category).label} · {gem.address}</div>
              <h2>{gem.name}</h2>
              <div className="small muted">
                {v.worthPct != null ? `💎 ${v.worthPct}% say worth the drive` : 'No reviews yet'} · {distance(distanceTo(gem), units)} away
              </div>
            </div>
            <button className="btn small" onClick={() => setSel(null)} aria-label="Close">✕</button>
          </div>
          {drives[0] && (
            <Link href={`/drive/${drives[0].id}`} className="row" style={{ flexWrap: 'nowrap' }}>
              <div className="thumb" style={{ width: 128, flex: 'none' }}><DriveThumb drive={drives[0]} gem={gem} /></div>
              <div className="grow small">
                <div className="ellipsis" style={{ fontWeight: 600 }}>▶ {drives[0].title}</div>
                <div className="muted">{drives.length} drive{drives.length === 1 ? '' : 's'} to this gem</div>
              </div>
            </Link>
          )}
          <Link href={`/gem/${gem.id}`} className="btn primary">Open gem</Link>
        </div>
      )}
    </main>
  );
}
