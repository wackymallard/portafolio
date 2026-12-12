'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Avatar from '@/components/Avatar';
import DriveCard from '@/components/DriveCard';
import {
  followerCount, followingCount, gemById, isFollowing, liveDrives, resetDemo, toggleFollow, updateProfile, userById, useDB,
} from '@/lib/data/store';
import { categoryInfo } from '@/lib/data/types';
import { useUnits } from '@/lib/format';

type Tab = 'drives' | 'gems' | 'collections' | 'saved';

export default function ProfilePage() {
  const { id } = useParams<{ id: string }>();
  const db = useDB();
  const [tab, setTab] = useState<Tab>('drives');
  const [editing, setEditing] = useState(false);
  const [units, setUnits] = useUnits();
  const user = userById(db, id);
  const [form, setForm] = useState({ name: user?.name ?? '', handle: user?.handle ?? '', bio: user?.bio ?? '' });
  if (!user) return <main className="container empty">This scout doesn’t exist.</main>;

  const isMe = user.id === db.meId;
  const drives = liveDrives(db).filter((d) => d.userId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  const gems = db.gems.filter((g) => g.createdBy === user.id && g.status === 'live');
  const collections = db.collections.filter((c) => c.userId === user.id && (c.isPublic || isMe));
  const saved = isMe ? db.saves.filter((s) => s.userId === db.meId).map((s) => gemById(db, s.gemId)).filter((g) => g && g.status === 'live') : [];

  const tabs: [Tab, string][] = [['drives', `Drives (${drives.length})`], ['gems', `Gems found (${gems.length})`], ['collections', `Collections (${collections.length})`]];
  if (isMe) tabs.push(['saved', `Saved (${saved.length})`]);

  return (
    <main className="container stack">
      <div className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
        <Avatar user={user} size={72} />
        <div className="grow stack" style={{ gap: 4 }}>
          {editing ? (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); updateProfile({ name: form.name.trim() || user.name, handle: form.handle.trim().replace(/^@/, '') || user.handle, bio: form.bio.trim() }); setEditing(false); }}>
              <label className="field">Name<input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
              <label className="field">Handle<input type="text" value={form.handle} onChange={(e) => setForm({ ...form, handle: e.target.value })} /></label>
              <label className="field">Bio<input type="text" value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} /></label>
              <div className="row"><button className="btn primary">Save</button><button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button></div>
            </form>
          ) : (
            <>
              <h1>{user.name}</h1>
              <div className="muted">@{user.handle}</div>
              <p>{user.bio}</p>
              <div className="small muted">
                <b style={{ color: 'var(--text)' }}>{followerCount(db, user.id)}</b> followers · <b style={{ color: 'var(--text)' }}>{followingCount(db, user.id)}</b> following
                {gems.length >= 3 && <> · <span className="badge">🏅 {gems.length} gems found</span></>}
                {drives.some((d) => db.gems.find((g) => g.id === d.gemId)?.createdBy === user.id) && <> · <span className="badge">🥇 First to find</span></>}
              </div>
            </>
          )}
        </div>
        {!editing && (isMe
          ? <button className="btn small" onClick={() => { setForm({ name: user.name, handle: user.handle, bio: user.bio }); setEditing(true); }}>Edit profile</button>
          : <button className={`btn ${isFollowing(db, user.id) ? 'on' : 'primary'}`} onClick={() => toggleFollow(user.id)}>{isFollowing(db, user.id) ? 'Following' : 'Follow'}</button>)}
      </div>

      <div className="tabs">{tabs.map(([t, label]) => <button key={t} className={`tab ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{label}</button>)}</div>

      {tab === 'drives' && (drives.length ? <div className="feed">{drives.map((d) => <DriveCard key={d.id} drive={d} />)}</div>
        : <div className="empty">{isMe ? <>No drives yet. <Link href="/post" className="btn primary small">Post your first drive</Link></> : 'No drives yet.'}</div>)}

      {tab === 'gems' && (gems.length ? <div className="stack">{gems.map((g) => (
        <Link key={g.id} href={`/gem/${g.id}`} className="card row"><span style={{ fontSize: 22 }}>{categoryInfo(g.category).icon}</span><div className="grow"><b>{g.name}</b><div className="small muted">{g.address}</div></div></Link>
      ))}</div> : <div className="empty">No gems found yet.</div>)}

      {tab === 'collections' && (collections.length ? <div className="stack">{collections.map((c) => (
        <Link key={c.id} href={`/collection/${c.id}`} className="card row"><span style={{ fontSize: 22 }}>📚</span><div className="grow"><b>{c.name}</b><div className="small muted">{c.gemIds.length} gems{c.isPublic ? '' : ' · private'}{c.description ? ` · ${c.description}` : ''}</div></div></Link>
      ))}</div> : <div className="empty">No collections yet{isMe ? '. Add gems to a collection from any gem page.' : '.'}</div>)}

      {tab === 'saved' && (saved.length ? <div className="stack">{saved.map((g) => g && (
        <Link key={g.id} href={`/gem/${g.id}`} className="card row"><span style={{ fontSize: 22 }}>{categoryInfo(g.category).icon}</span><div className="grow"><b>{g.name}</b><div className="small muted">{g.address}</div></div></Link>
      ))}</div> : <div className="empty">Nothing saved yet.</div>)}

      {isMe && (
        <section className="card stack" style={{ marginTop: 20 }}>
          <h2>Settings</h2>
          <div className="row"><span className="grow">Units</span>
            <button className={`chip ${units === 'metric' ? 'on' : ''}`} onClick={() => setUnits('metric')}>km, km/h</button>
            <button className={`chip ${units === 'imperial' ? 'on' : ''}`} onClick={() => setUnits('imperial')}>mi, mph</button>
          </div>
          {user.isAdmin && <div className="row"><span className="grow">Moderation</span><Link href="/admin" className="btn small">Open moderation queue</Link></div>}
          <div className="row"><span className="grow small muted">Reset the demo to its sample data. Deletes everything you posted in this browser.</span>
            <button className="btn small danger" onClick={() => { if (confirm('Reset all demo data?')) resetDemo(); }}>Reset demo</button>
          </div>
        </section>
      )}
    </main>
  );
}
