// Data model. Mirrors the tables in supabase/migrations/0001_init.sql so
// the browser store can be swapped for Supabase later.
//
// Glossary: the product plan's words (dashcam-hud/PLAN.md) and their names here.
//   Gem        -> Gem         (table gems)
//   Drive      -> Drive       (table drives)
//   Scout      -> User        (table profiles): a person who posts drives
//   Review     -> Review      (table reviews): one Verdict per person per gem
//   Moment     -> Moment      (table moments): a tip pinned to track time t
//   Collection -> Collection  (tables collections + collection_gems)

import type { LatLon } from '../geo';
import type { EdgeSpot, NodeId } from '../city/city';

export type Category = 'food' | 'coffee' | 'views' | 'nature' | 'shops' | 'art' | 'night';

export const CATEGORIES: { id: Category; label: string; icon: string; color: string }[] = [
  { id: 'food', label: 'Food', icon: '🌮', color: '#ff8a3d' },
  { id: 'coffee', label: 'Coffee', icon: '☕', color: '#c08552' },
  { id: 'views', label: 'Views', icon: '🌅', color: '#f2c94c' },
  { id: 'nature', label: 'Nature', icon: '🌳', color: '#4cc38a' },
  { id: 'shops', label: 'Shops', icon: '🛍️', color: '#b388ff' },
  { id: 'art', label: 'Art', icon: '🎨', color: '#ff6fa8' },
  { id: 'night', label: 'Night', icon: '🌙', color: '#6c8cff' },
];
export const categoryInfo = (c: Category) => CATEGORIES.find((x) => x.id === c)!;

export type User = {
  id: string;
  handle: string;
  name: string;
  bio: string;
  color: string;
  createdAt: number;
  isAdmin?: boolean;
};

export type Gem = {
  id: string;
  name: string;
  category: Category;
  description: string;
  tags: string[];
  location: LatLon;
  address: string;
  /** Position in the sample city, for sample gems. */
  spot?: EdgeSpot;
  createdBy: string;
  createdAt: number;
  status: 'live' | 'removed';
};

export type DriveSource =
  | { kind: 'sample'; from: NodeId; driverFactor: number; startHour: number }
  | {
      kind: 'upload'; trackKey: string;
      /** Video kept in this browser (IndexedDB), when Mux isn't configured. */
      videoKey: string | null;
      /** Video hosted on Mux with signed playback, already trimmed. */
      mux?: { assetId: string; playbackId: string };
      videoOffset: number; videoStart: number; videoEnd: number;
    };

export type Drive = {
  id: string;
  gemId: string;
  userId: string;
  title: string;
  description: string;
  source: DriveSource;
  duration: number;   // seconds
  distance: number;   // metres
  /** Hidden at the start of the route for privacy, in metres. */
  hiddenStart: number;
  thumbnail?: string; // data URL for uploads
  baseLikes: number;  // likes from before this demo, for sample data
  createdAt: number;
  status: 'processing' | 'live' | 'removed';
};

export type Verdict = 'worth' | 'okay' | 'skip';
export const VERDICTS: { id: Verdict; label: string; icon: string }[] = [
  { id: 'worth', label: 'Worth the drive', icon: '💎' },
  { id: 'okay', label: "It's okay", icon: '👌' },
  { id: 'skip', label: 'Skip it', icon: '👎' },
];

export type Review = { id: string; gemId: string; userId: string; verdict: Verdict; text: string; createdAt: number };
export type Comment = { id: string; driveId: string; userId: string; text: string; createdAt: number };
export type Moment = { id: string; driveId: string; userId: string; t: number; text: string; createdAt: number };
export type Like = { userId: string; driveId: string };
export type Save = { userId: string; gemId: string };
export type Follow = { followerId: string; followeeId: string };
export type Collection = {
  id: string; userId: string; name: string; description: string; isPublic: boolean; gemIds: string[]; createdAt: number;
};
export type Report = {
  id: string; userId: string; targetType: 'drive' | 'gem' | 'comment' | 'review'; targetId: string;
  reason: string; createdAt: number; status: 'open' | 'dismissed' | 'removed';
};

export type DB = {
  version: number;
  meId: string;
  users: User[];
  gems: Gem[];
  drives: Drive[];
  reviews: Review[];
  comments: Comment[];
  moments: Moment[];
  likes: Like[];
  saves: Save[];
  follows: Follow[];
  collections: Collection[];
  reports: Report[];
};
