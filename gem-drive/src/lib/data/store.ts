// Browser-only data store. Every function here corresponds to a query or
// insert against the Supabase tables in supabase/migrations; swapping this
// file for a Supabase client is the main step of moving to a real backend.

import { useSyncExternalStore } from 'react';
import { haversine, LatLon } from '../geo';
import { CITY_CENTER } from '../city/city';
import { Track } from '../hud/track';
import { clearBlobs, putBlob } from './blobs';
import { buildSeed, DB_VERSION } from './seed';
import type {
  Category, Collection, DB, Drive, Gem, Report, Review, User, Verdict,
} from './types';

const KEY = 'gemdrive:db';
let db: DB | null = null;
const listeners = new Set<() => void>();

function load(): DB {
  if (typeof window === 'undefined') return buildSeed(0);
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DB;
      if (parsed.version === DB_VERSION) return parsed;
    }
  } catch { /* fall through to a fresh seed */ }
  const fresh = buildSeed();
  persist(fresh);
  return fresh;
}

function persist(d: DB) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage full or disabled */ }
}

export function getDB(): DB {
  if (!db) db = load();
  return db;
}

function commit(mutate: (d: DB) => void) {
  const next = structuredClone(getDB());
  mutate(next);
  db = next;
  persist(next);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) { db = null; l(); }
  };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(l); window.removeEventListener('storage', onStorage); };
}

let serverSnapshot: DB | null = null;
export function useDB(): DB {
  return useSyncExternalStore(subscribe, getDB, () => (serverSnapshot ??= buildSeed(0)));
}

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export const me = (d: DB) => d.users.find((u) => u.id === d.meId)!;
export const userById = (d: DB, id: string) => d.users.find((u) => u.id === id);
export const gemById = (d: DB, id: string) => d.gems.find((g) => g.id === id);
export const driveById = (d: DB, id: string) => d.drives.find((x) => x.id === id);

export const liveDrives = (d: DB) => d.drives.filter((x) => x.status === 'live' && gemById(d, x.gemId)?.status === 'live');
export const liveGems = (d: DB) => d.gems.filter((g) => g.status === 'live');

export const likeCount = (d: DB, driveId: string) =>
  (driveById(d, driveId)?.baseLikes ?? 0) + d.likes.filter((l) => l.driveId === driveId).length;
export const isLiked = (d: DB, driveId: string) => d.likes.some((l) => l.driveId === driveId && l.userId === d.meId);
export const isSaved = (d: DB, gemId: string) => d.saves.some((s) => s.gemId === gemId && s.userId === d.meId);
export const isFollowing = (d: DB, userId: string) => d.follows.some((f) => f.followeeId === userId && f.followerId === d.meId);
export const followerCount = (d: DB, userId: string) => d.follows.filter((f) => f.followeeId === userId).length;
export const followingCount = (d: DB, userId: string) => d.follows.filter((f) => f.followerId === userId).length;

export const drivesForGem = (d: DB, gemId: string) => liveDrives(d).filter((x) => x.gemId === gemId).sort((a, b) => b.createdAt - a.createdAt);
export const reviewsForGem = (d: DB, gemId: string) => d.reviews.filter((r) => r.gemId === gemId).sort((a, b) => b.createdAt - a.createdAt);
export const commentsForDrive = (d: DB, driveId: string) => d.comments.filter((c) => c.driveId === driveId).sort((a, b) => a.createdAt - b.createdAt);
export const momentsForDrive = (d: DB, driveId: string) => d.moments.filter((m) => m.driveId === driveId).sort((a, b) => a.t - b.t);

export function verdictSummary(d: DB, gemId: string) {
  const rs = reviewsForGem(d, gemId);
  const count = (v: Verdict) => rs.filter((r) => r.verdict === v).length;
  const worth = count('worth');
  return { total: rs.length, worth, okay: count('okay'), skip: count('skip'), worthPct: rs.length ? Math.round((worth / rs.length) * 100) : null };
}

/** Where "near me" is measured from. The sample city has no real GPS, so this is the city centre. */
export const myLocation = (): LatLon => CITY_CENTER;
export const distanceTo = (g: Gem) => haversine(myLocation(), g.location);

/** Trending: likes, decayed by age (half-life of about 4 days). */
export function trendScore(d: DB, drive: Drive) {
  const ageDays = (Date.now() - drive.createdAt) / 86400000;
  return (likeCount(d, drive.id) + 5 * commentsForDrive(d, drive.id).length) * Math.pow(0.5, ageDays / 4);
}

export function search(d: DB, q: string) {
  const s = q.trim().toLowerCase();
  if (!s) return { gems: [], users: [], collections: [] };
  const has = (...xs: string[]) => xs.some((x) => x.toLowerCase().includes(s));
  return {
    gems: liveGems(d).filter((g) => has(g.name, g.description, g.address, g.category, ...g.tags)),
    users: d.users.filter((u) => u.id !== d.meId && has(u.name, u.handle, u.bio)),
    collections: d.collections.filter((c) => c.isPublic && has(c.name, c.description)),
  };
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export function toggleLike(driveId: string) {
  commit((d) => {
    const i = d.likes.findIndex((l) => l.driveId === driveId && l.userId === d.meId);
    if (i >= 0) d.likes.splice(i, 1); else d.likes.push({ userId: d.meId, driveId });
  });
}

export function toggleSave(gemId: string) {
  commit((d) => {
    const i = d.saves.findIndex((s) => s.gemId === gemId && s.userId === d.meId);
    if (i >= 0) d.saves.splice(i, 1); else d.saves.push({ userId: d.meId, gemId });
  });
}

export function toggleFollow(userId: string) {
  commit((d) => {
    if (userId === d.meId) return;
    const i = d.follows.findIndex((f) => f.followeeId === userId && f.followerId === d.meId);
    if (i >= 0) d.follows.splice(i, 1); else d.follows.push({ followerId: d.meId, followeeId: userId });
  });
}

export function addReview(gemId: string, verdict: Verdict, text: string) {
  commit((d) => {
    // One review per person per gem: replace an older one.
    d.reviews = d.reviews.filter((r) => !(r.gemId === gemId && r.userId === d.meId));
    d.reviews.push({ id: newId('r'), gemId, userId: d.meId, verdict, text: text.trim(), createdAt: Date.now() });
  });
}

export function addComment(driveId: string, text: string) {
  if (!text.trim()) return;
  commit((d) => { d.comments.push({ id: newId('c'), driveId, userId: d.meId, text: text.trim(), createdAt: Date.now() }); });
}

export function addMoment(driveId: string, t: number, text: string) {
  if (!text.trim()) return;
  commit((d) => { d.moments.push({ id: newId('m'), driveId, userId: d.meId, t: +t.toFixed(1), text: text.trim(), createdAt: Date.now() }); });
}

export function deleteOwn(kind: 'comments' | 'moments' | 'reviews', id: string) {
  commit((d) => {
    const list = d[kind] as { id: string; userId: string }[];
    const i = list.findIndex((x) => x.id === id && x.userId === d.meId);
    if (i >= 0) list.splice(i, 1);
  });
}

export function createCollection(name: string, description: string, isPublic: boolean, firstGemId?: string): string {
  const id = newId('col');
  commit((d) => {
    d.collections.push({ id, userId: d.meId, name: name.trim(), description: description.trim(), isPublic, gemIds: firstGemId ? [firstGemId] : [], createdAt: Date.now() });
  });
  return id;
}

export function toggleInCollection(collectionId: string, gemId: string) {
  commit((d) => {
    const c = d.collections.find((x) => x.id === collectionId && x.userId === d.meId);
    if (!c) return;
    c.gemIds = c.gemIds.includes(gemId) ? c.gemIds.filter((g) => g !== gemId) : [...c.gemIds, gemId];
  });
}

export function deleteCollection(collectionId: string) {
  commit((d) => { d.collections = d.collections.filter((c) => !(c.id === collectionId && c.userId === d.meId)); });
}

export function report(targetType: Report['targetType'], targetId: string, reason: string) {
  commit((d) => {
    d.reports.push({ id: newId('rep'), userId: d.meId, targetType, targetId, reason, createdAt: Date.now(), status: 'open' });
  });
}

/** Moderation: dismiss a report, or remove what it points at. */
export function resolveReport(reportId: string, action: 'dismissed' | 'removed') {
  commit((d) => {
    const r = d.reports.find((x) => x.id === reportId);
    if (!r || !me(d).isAdmin) return;
    r.status = action;
    if (action !== 'removed') return;
    if (r.targetType === 'drive') { const x = d.drives.find((y) => y.id === r.targetId); if (x) x.status = 'removed'; }
    if (r.targetType === 'gem') { const x = d.gems.find((y) => y.id === r.targetId); if (x) x.status = 'removed'; }
    if (r.targetType === 'comment') d.comments = d.comments.filter((c) => c.id !== r.targetId);
    if (r.targetType === 'review') d.reviews = d.reviews.filter((c) => c.id !== r.targetId);
  });
}

export function restore(targetType: 'drive' | 'gem', id: string) {
  commit((d) => {
    if (!me(d).isAdmin) return;
    const list = targetType === 'drive' ? d.drives : d.gems;
    const x = list.find((y) => y.id === id);
    if (x) x.status = 'live';
  });
}

export function updateProfile(patch: Partial<Pick<User, 'name' | 'handle' | 'bio'>>) {
  commit((d) => { Object.assign(me(d), patch); });
}

export function createGem(input: { name: string; category: Category; description: string; tags: string[]; location: LatLon; address: string }): string {
  const id = newId('g');
  commit((d) => {
    d.gems.push({ id, ...input, createdBy: d.meId, createdAt: Date.now(), status: 'live' });
  });
  return id;
}

/** Publish a drive: the track and video go to blob storage, the rest to the table. */
export async function publishDrive(input: {
  gemId: string; title: string; description: string; track: Track;
  /** Kept in this browser. Leave null when the video went to Mux. */
  video: Blob | null;
  mux?: { assetId: string; playbackId: string };
  videoOffset: number; hiddenStart: number; thumbnail?: string;
}): Promise<string> {
  const id = newId('d');
  const trackKey = `track:${id}`;
  const videoKey = input.video ? `video:${id}` : null;
  await putBlob(trackKey, input.track);
  if (input.video && videoKey) await putBlob(videoKey, input.video);
  const S = input.track.samples;
  commit((d) => {
    d.drives.push({
      id, gemId: input.gemId, userId: d.meId, title: input.title.trim(), description: input.description.trim(),
      source: {
        kind: 'upload', trackKey, videoKey, ...(input.mux ? { mux: input.mux } : {}), videoOffset: input.videoOffset,
        videoStart: S[0].t - input.videoOffset, videoEnd: S[S.length - 1].t - input.videoOffset,
      },
      duration: S[S.length - 1].t - S[0].t, distance: input.track.length, hiddenStart: input.hiddenStart,
      thumbnail: input.thumbnail, baseLikes: 0, createdAt: Date.now(), status: 'live',
    });
  });
  return id;
}

export async function resetDemo() {
  localStorage.removeItem(KEY);
  await clearBlobs().catch(() => {});
  db = null;
  listeners.forEach((l) => l());
}

export type { Collection, Review };
