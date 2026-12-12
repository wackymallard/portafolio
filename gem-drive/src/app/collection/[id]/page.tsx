'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import Avatar from '@/components/Avatar';
import CityMap from '@/components/CityMap';
import ShareButton from '@/components/ShareButton';
import { deleteCollection, gemById, toggleInCollection, userById, useDB, verdictSummary } from '@/lib/data/store';
import { categoryInfo, type Gem } from '@/lib/data/types';

export default function CollectionPage() {
  const { id } = useParams<{ id: string }>();
  const db = useDB();
  const router = useRouter();
  const col = db.collections.find((c) => c.id === id);
  if (!col || (!col.isPublic && col.userId !== db.meId)) return <main className="container empty">This collection doesn’t exist or is private.</main>;
  const owner = userById(db, col.userId)!;
  const isMine = col.userId === db.meId;
  const gems = col.gemIds.map((g) => gemById(db, g)).filter((g): g is Gem => !!g && g.status === 'live');

  return (
    <main className="container">
      <div className="layout-2">
        <div className="stack">
          <div className="small muted">📚 Collection{col.isPublic ? '' : ' · private'}</div>
          <h1>{col.name}</h1>
          {col.description && <p>{col.description}</p>}
          <Link href={`/profile/${owner.id}`} className="row small"><Avatar user={owner} size={24} /> {owner.name} · {gems.length} gems</Link>
          <div className="row">
            <ShareButton title={col.name} />
            {isMine && <button className="btn small danger" onClick={() => { if (confirm('Delete this collection?')) { deleteCollection(col.id); router.push(`/profile/${db.meId}`); } }}>Delete</button>}
          </div>
          <div className="stack">
            {gems.map((g, i) => {
              const v = verdictSummary(db, g.id);
              return (
                <div key={g.id} className="card row" style={{ flexWrap: 'nowrap' }}>
                  <b className="muted" style={{ width: 20 }}>{i + 1}</b>
                  <span style={{ fontSize: 22 }}>{categoryInfo(g.category).icon}</span>
                  <Link href={`/gem/${g.id}`} className="grow">
                    <b>{g.name}</b>
                    <div className="small muted">{g.address}{v.worthPct != null ? ` · 💎 ${v.worthPct}% worth it` : ''}</div>
                  </Link>
                  {isMine && <button className="btn small" onClick={() => toggleInCollection(col.id, g.id)}>Remove</button>}
                </div>
              );
            })}
            {!gems.length && <div className="empty">No gems yet. Add some from any gem page.</div>}
          </div>
        </div>
        <aside><CityMap gems={gems} fit="content" style={{ height: 380 }} /></aside>
      </div>
    </main>
  );
}
