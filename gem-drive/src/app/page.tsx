'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import DriveCard from '@/components/DriveCard';
import { distanceTo, gemById, liveDrives, trendScore, useDB } from '@/lib/data/store';
import { CATEGORIES, type Category } from '@/lib/data/types';
import { CITY_NAME } from '@/lib/city/city';

type Tab = 'near' | 'trending' | 'following' | 'new';

export default function FeedPage() {
  const db = useDB();
  const [tab, setTab] = useState<Tab>('near');
  const [cat, setCat] = useState<Category | null>(null);

  const drives = useMemo(() => {
    let list = liveDrives(db);
    if (cat) list = list.filter((d) => gemById(db, d.gemId)?.category === cat);
    if (tab === 'following') {
      const following = new Set(db.follows.filter((f) => f.followerId === db.meId).map((f) => f.followeeId));
      list = list.filter((d) => following.has(d.userId));
    }
    const sorters: Record<Tab, (a: typeof list[0], b: typeof list[0]) => number> = {
      near: (a, b) => distanceTo(gemById(db, a.gemId)!) - distanceTo(gemById(db, b.gemId)!),
      trending: (a, b) => trendScore(db, b) - trendScore(db, a),
      following: (a, b) => b.createdAt - a.createdAt,
      new: (a, b) => b.createdAt - a.createdAt,
    };
    return [...list].sort(sorters[tab]);
  }, [db, tab, cat]);

  return (
    <main className="container stack">
      <div className="row spread">
        <div>
          <h1>Hidden gems in {CITY_NAME}</h1>
          <p className="muted small">Watch the drive, then go yourself.</p>
        </div>
      </div>
      <div className="notice">
        Sample city: every place, person and drive here is made up, so you can try the app. Anything you post or write stays in this browser.
      </div>
      <div className="tabs">
        {([['near', 'Near me'], ['trending', 'Trending'], ['following', 'Following'], ['new', 'New']] as [Tab, string][]).map(([id, label]) => (
          <button key={id} className={`tab ${tab === id ? 'on' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div className="chips">
        <button className={`chip ${!cat ? 'on' : ''}`} onClick={() => setCat(null)}>All</button>
        {CATEGORIES.map((c) => (
          <button key={c.id} className={`chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.icon} {c.label}</button>
        ))}
      </div>
      {drives.length ? (
        <div className="feed">{drives.map((d) => <DriveCard key={d.id} drive={d} />)}</div>
      ) : (
        <div className="empty">
          {tab === 'following' ? <>No drives from people you follow yet. <Link href="/search" className="muted">Find scouts to follow</Link>.</> : 'No drives here yet.'}
        </div>
      )}
    </main>
  );
}
