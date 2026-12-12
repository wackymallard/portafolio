'use client';
import Link from 'next/link';
import Avatar from './Avatar';
import DriveThumb from './DriveThumb';
import { clockTime, compact, distance, timeAgo, useUnits } from '@/lib/format';
import { distanceTo, gemById, likeCount, userById, useDB } from '@/lib/data/store';
import { categoryInfo, type Drive } from '@/lib/data/types';

export default function DriveCard({ drive }: { drive: Drive }) {
  const db = useDB();
  const [units] = useUnits();
  const gem = gemById(db, drive.gemId);
  const user = userById(db, drive.userId);
  if (!gem || !user) return null;
  const cat = categoryInfo(gem.category);
  return (
    <article className="drive-card">
      <Link href={`/drive/${drive.id}`} className="thumb">
        <DriveThumb drive={drive} gem={gem} />
        <span className="cat">{cat.icon} {cat.label}</span>
        <span className="dur">{clockTime(drive.duration)}</span>
      </Link>
      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
        <Link href={`/profile/${user.id}`}><Avatar user={user} size={36} /></Link>
        <div className="grow">
          <Link href={`/drive/${drive.id}`}><h3>{drive.title}</h3></Link>
          <div className="small muted">
            <Link href={`/gem/${gem.id}`} style={{ color: 'var(--text)' }}>📍 {gem.name}</Link>
            {' · '}{distance(distanceTo(gem), units)} away
          </div>
          <div className="tiny muted">
            <Link href={`/profile/${user.id}`}>@{user.handle}</Link> · ♥ {compact(likeCount(db, drive.id))} · {timeAgo(drive.createdAt)}
          </div>
        </div>
      </div>
    </article>
  );
}
