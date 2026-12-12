'use client';
import Link from 'next/link';
import { driveById, gemById, me, resolveReport, restore, userById, useDB } from '@/lib/data/store';
import type { DB, Report } from '@/lib/data/types';
import { timeAgo } from '@/lib/format';

function describe(db: DB, r: Report): { text: string; href?: string } {
  if (r.targetType === 'drive') { const d = driveById(db, r.targetId); return { text: d ? `Drive: “${d.title}”` : 'Drive (deleted)', href: d ? `/drive/${d.id}` : undefined }; }
  if (r.targetType === 'gem') { const g = gemById(db, r.targetId); return { text: g ? `Gem: ${g.name}` : 'Gem (deleted)', href: g ? `/gem/${g.id}` : undefined }; }
  if (r.targetType === 'comment') { const c = db.comments.find((x) => x.id === r.targetId); return { text: c ? `Comment: “${c.text}”` : 'Comment (deleted)', href: c ? `/drive/${c.driveId}` : undefined }; }
  const v = db.reviews.find((x) => x.id === r.targetId);
  return { text: v ? `Review: “${v.text}”` : 'Review (deleted)', href: v ? `/gem/${v.gemId}` : undefined };
}

export default function AdminPage() {
  const db = useDB();
  if (!me(db).isAdmin) return <main className="container empty">Moderators only.</main>;
  const open = db.reports.filter((r) => r.status === 'open').sort((a, b) => b.createdAt - a.createdAt);
  const closed = db.reports.filter((r) => r.status !== 'open').sort((a, b) => b.createdAt - a.createdAt);
  const removed = [...db.drives.filter((d) => d.status === 'removed').map((d) => ({ type: 'drive' as const, id: d.id, label: d.title })),
    ...db.gems.filter((g) => g.status === 'removed').map((g) => ({ type: 'gem' as const, id: g.id, label: g.name }))];

  return (
    <main className="container stack" style={{ maxWidth: 820 }}>
      <h1>Moderation</h1>
      <p className="small muted">In the demo you are a moderator, so you can try this. In the real app only moderators see this page.</p>
      <h2>Open reports ({open.length})</h2>
      {open.map((r) => {
        const d = describe(db, r);
        return (
          <div key={r.id} className="card stack">
            <div className="row spread"><span className="badge">⚑ {r.reason}</span><span className="tiny muted">by @{userById(db, r.userId)?.handle} · {timeAgo(r.createdAt)}</span></div>
            <div>{d.href ? <Link href={d.href}>{d.text}</Link> : d.text}</div>
            <div className="row">
              <button className="btn small" onClick={() => resolveReport(r.id, 'dismissed')}>Dismiss</button>
              <button className="btn small danger" onClick={() => resolveReport(r.id, 'removed')}>Remove content</button>
            </div>
          </div>
        );
      })}
      {!open.length && <div className="empty">No open reports. 🎉</div>}
      {removed.length > 0 && <><h2>Removed</h2>{removed.map((x) => (
        <div key={x.id} className="card row"><span className="grow">{x.type === 'drive' ? 'Drive' : 'Gem'}: {x.label}</span><button className="btn small" onClick={() => restore(x.type, x.id)}>Restore</button></div>
      ))}</>}
      {closed.length > 0 && <><h2>Closed reports</h2>{closed.map((r) => (
        <div key={r.id} className="small muted">{r.status === 'removed' ? 'Removed' : 'Dismissed'}: {r.reason} · {describe(db, r).text}</div>
      ))}</>}
    </main>
  );
}
