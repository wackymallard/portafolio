'use client';
import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Avatar from '@/components/Avatar';
import HudPlayer, { PlayerHandle } from '@/components/HudPlayer';
import ReportButton from '@/components/ReportButton';
import ShareButton from '@/components/ShareButton';
import {
  addComment, addMoment, commentsForDrive, deleteOwn, driveById, gemById, isFollowing, isLiked, isSaved, likeCount, me,
  momentsForDrive, toggleFollow, toggleLike, toggleSave, userById, useDB, verdictSummary,
} from '@/lib/data/store';
import { useTrack, useVideoUrl } from '@/lib/data/tracks';
import { startT } from '@/lib/hud/track';
import { categoryInfo } from '@/lib/data/types';
import { clockTime, compact, distance, timeAgo, useUnits } from '@/lib/format';

export default function DrivePage() {
  const { id } = useParams<{ id: string }>();
  const db = useDB();
  const [units] = useUnits();
  const drive = driveById(db, id);
  const gem = drive ? gemById(db, drive.gemId) : undefined;
  const user = drive ? userById(db, drive.userId) : undefined;
  const { track, error } = useTrack(drive, gem);
  const videoUrl = useVideoUrl(drive);
  const player = useRef<PlayerHandle>(null);
  const [comment, setComment] = useState('');
  const [momentText, setMomentText] = useState('');
  const moments = drive ? momentsForDrive(db, drive.id) : [];
  const markers = useMemo(() => moments.map((m) => m.t), [moments]);

  if (!drive || !gem || !user) return <main className="container empty">This drive doesn’t exist.</main>;
  if (drive.status === 'removed' || gem.status === 'removed') return <main className="container empty">This drive was removed by a moderator.</main>;

  const t0 = track ? startT(track) : 0;
  const cat = categoryInfo(gem.category);
  const v = verdictSummary(db, gem.id);
  const comments = commentsForDrive(db, drive.id);
  const isUpload = drive.source.kind === 'upload';
  const needsVideo = isUpload && drive.source.kind === 'upload' && drive.source.videoKey;
  const ready = track && (!needsVideo || videoUrl);

  return (
    <main className="container">
      <div className="layout-2">
        <div className="stack">
          {ready ? (
            <HudPlayer ref={player} track={track!} videoUrl={videoUrl}
              videoOffset={drive.source.kind === 'upload' ? drive.source.videoOffset : 0} markers={markers}
              analytics={{ videoId: drive.id, title: drive.title, viewerId: me(db).id }} />
          ) : (
            <div className="player" style={{ aspectRatio: '16 / 9', display: 'grid', placeItems: 'center' }}>
              <span className="muted">{error ?? 'Loading drive…'}</span>
            </div>
          )}

          <div className="stack" style={{ gap: 6 }}>
            <h1 style={{ fontSize: 22 }}>{drive.title}</h1>
            <div className="small muted">
              {compact(likeCount(db, drive.id))} likes · {distance(drive.distance, units)} · {clockTime(drive.duration)} · posted {timeAgo(drive.createdAt)}
              {' · '}<span title="The start of every route is hidden to protect where people live">🔒 first {drive.hiddenStart} m hidden</span>
            </div>
          </div>

          <div className="row">
            <button className={`btn ${isLiked(db, drive.id) ? 'on' : ''}`} onClick={() => toggleLike(drive.id)}>
              {isLiked(db, drive.id) ? '♥ Liked' : '♡ Like'}
            </button>
            <button className={`btn ${isSaved(db, gem.id) ? 'on' : ''}`} onClick={() => toggleSave(gem.id)}>
              {isSaved(db, gem.id) ? '★ Saved' : '☆ Save gem'}
            </button>
            <ShareButton title={drive.title} />
            <ReportButton type="drive" id={drive.id} />
          </div>

          <div className="card row" style={{ flexWrap: 'nowrap' }}>
            <Link href={`/profile/${user.id}`}><Avatar user={user} size={44} /></Link>
            <div className="grow">
              <Link href={`/profile/${user.id}`}><b>{user.name}</b> <span className="muted">@{user.handle}</span></Link>
              <p className="small">{drive.description}</p>
            </div>
            {user.id !== db.meId && (
              <button className={`btn small ${isFollowing(db, user.id) ? 'on' : ''}`} onClick={() => toggleFollow(user.id)}>
                {isFollowing(db, user.id) ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          <section className="card stack">
            <h2>Moments</h2>
            <p className="small muted">Tips pinned to a time in the drive. Click one to jump there.</p>
            {moments.map((m) => {
              const mu = userById(db, m.userId);
              return (
                <div key={m.id} className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  <button className="btn small" onClick={() => player.current?.seekTrack(m.t - 4)} style={{ fontVariantNumeric: 'tabular-nums' }}>
                    ▶ {clockTime(m.t - t0)}
                  </button>
                  <div className="grow small">{m.text} <span className="muted">— @{mu?.handle}</span></div>
                  {m.userId === db.meId && <button className="btn small" onClick={() => deleteOwn('moments', m.id)}>Delete</button>}
                </div>
              );
            })}
            {!moments.length && <p className="small muted">No moments yet.</p>}
            <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => {
              e.preventDefault();
              if (!player.current) return;
              addMoment(drive.id, player.current.trackTime(), momentText);
              setMomentText('');
            }}>
              <input type="text" placeholder="Add a tip at the current time, e.g. “entrance is behind the gas station”" value={momentText} onChange={(e) => setMomentText(e.target.value)} />
              <button className="btn" disabled={!momentText.trim() || !ready}>Pin</button>
            </form>
          </section>

          <section className="card stack">
            <h2>Comments ({comments.length})</h2>
            {comments.map((c) => {
              const cu = userById(db, c.userId)!;
              return (
                <div key={c.id} className="list-item">
                  <Avatar user={cu} size={32} />
                  <div className="grow">
                    <div className="small"><b>{cu.name}</b> <span className="muted">· {timeAgo(c.createdAt)}</span></div>
                    <p>{c.text}</p>
                    <div className="row" style={{ marginTop: 4 }}>
                      {c.userId === db.meId
                        ? <button className="btn small" onClick={() => deleteOwn('comments', c.id)}>Delete</button>
                        : <ReportButton type="comment" id={c.id} />}
                    </div>
                  </div>
                </div>
              );
            })}
            <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={(e) => { e.preventDefault(); addComment(drive.id, comment); setComment(''); }}>
              <input type="text" placeholder="Add a comment" value={comment} onChange={(e) => setComment(e.target.value)} />
              <button className="btn" disabled={!comment.trim()}>Post</button>
            </form>
          </section>
        </div>

        <aside className="stack">
          <Link href={`/gem/${gem.id}`} className="card stack" style={{ gap: 6 }}>
            <div className="small muted">{cat.icon} {cat.label} · destination</div>
            <h2>{gem.name}</h2>
            <div className="small muted">📍 {gem.address}</div>
            <p className="small">{gem.description}</p>
            <div className="small">{v.worthPct != null ? `💎 ${v.worthPct}% say worth the drive (${v.total})` : 'No reviews yet'}</div>
            <span className="btn primary" style={{ marginTop: 6 }}>See gem, reviews and directions</span>
          </Link>
        </aside>
      </div>
    </main>
  );
}
