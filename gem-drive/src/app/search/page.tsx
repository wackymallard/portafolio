'use client';
import { useState } from 'react';
import Link from 'next/link';
import Avatar from '@/components/Avatar';
import { followerCount, search, useDB } from '@/lib/data/store';
import { CATEGORIES, categoryInfo } from '@/lib/data/types';
import { AVENUES, STREETS } from '@/lib/city/city';

export default function SearchPage() {
  const db = useDB();
  const [q, setQ] = useState('');
  const r = search(db, q);
  const nothing = q.trim() && !r.gems.length && !r.users.length && !r.collections.length;
  return (
    <main className="container stack" style={{ maxWidth: 760 }}>
      <input type="search" autoFocus placeholder="Search gems, streets, categories, scouts…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q.trim() && (
        <div className="stack">
          <h2>Browse</h2>
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {CATEGORIES.map((c) => <button key={c.id} className="chip" onClick={() => setQ(c.id)}>{c.icon} {c.label}</button>)}
          </div>
          <h2>Streets</h2>
          <div className="chips" style={{ flexWrap: 'wrap' }}>
            {[STREETS[1], STREETS[4], AVENUES[4], STREETS[6], AVENUES[9]].map((s) => <button key={s} className="chip" onClick={() => setQ(s)}>{s}</button>)}
          </div>
          <h2>Scouts</h2>
          {db.users.filter((u) => u.id !== db.meId).map((u) => (
            <Link key={u.id} href={`/profile/${u.id}`} className="row"><Avatar user={u} size={36} /><div className="grow"><b>{u.name}</b> <span className="muted small">@{u.handle} · {followerCount(db, u.id)} followers</span><div className="small muted">{u.bio}</div></div></Link>
          ))}
        </div>
      )}
      {r.gems.length > 0 && <h2>Gems</h2>}
      {r.gems.map((g) => (
        <Link key={g.id} href={`/gem/${g.id}`} className="card row"><span style={{ fontSize: 22 }}>{categoryInfo(g.category).icon}</span><div className="grow"><b>{g.name}</b><div className="small muted">{g.address} · {g.tags.map((t) => `#${t}`).join(' ')}</div></div></Link>
      ))}
      {r.users.length > 0 && <h2>Scouts</h2>}
      {r.users.map((u) => (
        <Link key={u.id} href={`/profile/${u.id}`} className="card row"><Avatar user={u} size={36} /><div className="grow"><b>{u.name}</b> <span className="muted small">@{u.handle}</span><div className="small muted">{u.bio}</div></div></Link>
      ))}
      {r.collections.length > 0 && <h2>Collections</h2>}
      {r.collections.map((c) => (
        <Link key={c.id} href={`/collection/${c.id}`} className="card row"><span style={{ fontSize: 22 }}>📚</span><div className="grow"><b>{c.name}</b><div className="small muted">{c.gemIds.length} gems · {c.description}</div></div></Link>
      ))}
      {nothing && <div className="empty">Nothing found for “{q}”.</div>}
    </main>
  );
}
