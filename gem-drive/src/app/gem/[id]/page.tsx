'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Avatar from '@/components/Avatar';
import CityMap from '@/components/CityMap';
import CollectionPicker from '@/components/CollectionPicker';
import DriveCard from '@/components/DriveCard';
import ReportButton from '@/components/ReportButton';
import ShareButton from '@/components/ShareButton';
import {
  addReview, deleteOwn, distanceTo, drivesForGem, gemById, isSaved, reviewsForGem, toggleSave, userById, useDB, verdictSummary,
} from '@/lib/data/store';
import { sampleTrackFor, trackCoords } from '@/lib/data/tracks';
import { VERDICTS, categoryInfo, type Verdict } from '@/lib/data/types';
import { distance, timeAgo, useUnits } from '@/lib/format';

export default function GemPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDB();
  const [units] = useUnits();
  const gem = gemById(db, id);
  const [verdict, setVerdict] = useState<Verdict>('worth');
  const [text, setText] = useState('');
  const drives = gem ? drivesForGem(db, gem.id) : [];
  const routes = useMemo(() => (gem ? drives.filter((d) => d.source.kind === 'sample')
    .map((d, i) => ({ id: d.id, coords: trackCoords(sampleTrackFor(d, gem)), faded: i > 0 })) : []), [drives, gem]);

  if (!gem) return <main className="container empty">This gem doesn’t exist.</main>;
  if (gem.status === 'removed') return <main className="container empty">This gem was removed by a moderator.</main>;

  const cat = categoryInfo(gem.category);
  const v = verdictSummary(db, gem.id);
  const reviews = reviewsForGem(db, gem.id);
  const finder = userById(db, gem.createdBy);
  const mine = reviews.find((r) => r.userId === db.meId);
  const { lat, lon } = gem.location;
  const dest = `${lat.toFixed(6)},${lon.toFixed(6)}`;

  return (
    <main className="container">
      <div className="layout-2">
        <div className="stack">
          <div className="stack" style={{ gap: 6 }}>
            <div className="small muted">{cat.icon} {cat.label} · 📍 {gem.address} · {distance(distanceTo(gem), units)} away</div>
            <h1>{gem.name}</h1>
            {finder && <div className="small muted">Found by <Link href={`/profile/${finder.id}`}>@{finder.handle}</Link> · {timeAgo(gem.createdAt)}</div>}
          </div>
          <p>{gem.description}</p>
          <div className="row">{gem.tags.map((t) => <span key={t} className="badge">#{t}</span>)}</div>
          <div className="row">
            <button className={`btn ${isSaved(db, gem.id) ? 'on' : ''}`} onClick={() => toggleSave(gem.id)}>{isSaved(db, gem.id) ? '★ Saved' : '☆ Save'}</button>
            <ShareButton title={gem.name} />
            <ReportButton type="gem" id={gem.id} />
          </div>
          <CollectionPicker gemId={gem.id} />

          <section className="stack">
            <div className="row spread">
              <h2>Drives to this gem ({drives.length})</h2>
              <Link href={`/post?gem=${gem.id}`} className="btn small">+ Post your drive</Link>
            </div>
            <div className="feed">{drives.map((d) => <DriveCard key={d.id} drive={d} />)}</div>
          </section>

          <section className="card stack">
            <h2>Reviews</h2>
            {v.total > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                <div className="verdict-bar">
                  <span style={{ width: `${(v.worth / v.total) * 100}%`, background: 'var(--accent)' }} />
                  <span style={{ width: `${(v.okay / v.total) * 100}%`, background: '#8d9aa8' }} />
                  <span style={{ width: `${(v.skip / v.total) * 100}%`, background: 'var(--red)' }} />
                </div>
                <div className="small muted">💎 {v.worth} worth the drive · 👌 {v.okay} okay · 👎 {v.skip} skip it</div>
              </div>
            )}
            <form className="stack" onSubmit={(e) => { e.preventDefault(); addReview(gem.id, verdict, text); setText(''); }}>
              <div className="row">
                {VERDICTS.map((x) => (
                  <button type="button" key={x.id} className={`chip ${verdict === x.id ? 'on' : ''}`} onClick={() => setVerdict(x.id)}>{x.icon} {x.label}</button>
                ))}
              </div>
              <div className="row" style={{ flexWrap: 'nowrap' }}>
                <input type="text" placeholder={mine ? 'Update your review' : 'Been there? How was it?'} value={text} onChange={(e) => setText(e.target.value)} />
                <button className="btn primary" disabled={!text.trim()}>{mine ? 'Update' : 'Post'}</button>
              </div>
            </form>
            <div>
              {reviews.map((r) => {
                const u = userById(db, r.userId)!;
                const vv = VERDICTS.find((x) => x.id === r.verdict)!;
                return (
                  <div key={r.id} className="list-item">
                    <Link href={`/profile/${u.id}`}><Avatar user={u} size={32} /></Link>
                    <div className="grow">
                      <div className="small"><b>{u.name}</b> <span className="badge">{vv.icon} {vv.label}</span> <span className="muted">· {timeAgo(r.createdAt)}</span></div>
                      <p>{r.text}</p>
                      <div className="row" style={{ marginTop: 4 }}>
                        {r.userId === db.meId
                          ? <button className="btn small" onClick={() => deleteOwn('reviews', r.id)}>Delete</button>
                          : <ReportButton type="review" id={r.id} />}
                      </div>
                    </div>
                  </div>
                );
              })}
              {!reviews.length && <p className="small muted">No reviews yet. Be the first.</p>}
            </div>
          </section>
        </div>

        <aside className="stack">
          <CityMap gems={[gem]} routes={routes} fit="content" style={{ height: 300 }} />
          <div className="card stack">
            <h2>Take me there</h2>
            <p className="small muted">Opens directions in your maps app.</p>
            <a className="btn primary" href={`https://www.google.com/maps/dir/?api=1&destination=${dest}`} target="_blank" rel="noreferrer">Google Maps</a>
            <a className="btn" href={`https://maps.apple.com/?daddr=${dest}`} target="_blank" rel="noreferrer">Apple Maps</a>
            <a className="btn" href={`https://waze.com/ul?ll=${dest}&navigate=yes`} target="_blank" rel="noreferrer">Waze</a>
            {gem.spot && <p className="tiny muted">This is a sample place, so the directions lead to its made-up coordinates.</p>}
          </div>
        </aside>
      </div>
    </main>
  );
}
