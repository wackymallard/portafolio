// Sample content for the made-up city of Mallard Bay. Every place and
// person here is fictional.

import { EdgeSpot, nodeId, spotAddress, spotLatLon } from '../city/city';
import { durationOf } from '../hud/track';
import { sampleTrackFor } from './tracks';
import type { Category, DB, Drive, Gem, Moment, Review, User, Verdict } from './types';

export const DB_VERSION = 3;
const DAY = 86400000;
const HOUR = 3600000;

const on = (i: number, j: number, dir: 'E' | 'N', f: number): EdgeSpot =>
  ({ a: nodeId(i, j), b: dir === 'E' ? nodeId(i + 1, j) : nodeId(i, j + 1), f });

const USERS: Omit<User, 'createdAt'>[] = [
  { id: 'u-maya', handle: 'mayafinds', name: 'Maya R.', bio: 'Always hunting for the best cheap eats in Mallard Bay.', color: '#ff8a3d' },
  { id: 'u-diego', handle: 'tacoscout', name: 'Diego S.', bio: "If it comes in a tortilla, I've tried it.", color: '#4cc38a' },
  { id: 'u-priya', handle: 'priyawanders', name: 'Priya K.', bio: 'Views, trails and quiet corners.', color: '#6c8cff' },
  { id: 'u-sam', handle: 'nightowl_sam', name: 'Sam O.', bio: 'I review things that are open after midnight.', color: '#b388ff' },
  { id: 'u-lena', handle: 'lenareads', name: 'Lena F.', bio: 'Bookshops, records, anything with a back room.', color: '#ff6fa8' },
  { id: 'u-marcus', handle: 'marcus_drives', name: 'Marcus T.', bio: 'Dash cam always on. Mallard Bay lifer.', color: '#f2c94c', isAdmin: false },
];

type GemSeed = { id: string; name: string; category: Category; spot: EdgeSpot; by: string; days: number; tags: string[]; description: string };

const GEMS: GemSeed[] = [
  { id: 'g-tacos', name: "Abuela Rosa's Taco Window", category: 'food', spot: on(2, 1, 'E', 0.6), by: 'u-diego', days: 40, tags: ['tacos', 'cash only', 'cheap eats'],
    description: 'A walk-up window at the back of a laundromat. Al pastor straight off the spit and handmade tortillas. Cash only, and they close when they run out, usually by 8pm.' },
  { id: 'g-fern', name: 'The Fern Room', category: 'coffee', spot: on(5, 5, 'N', 0.4), by: 'u-lena', days: 33, tags: ['espresso', 'plants', 'quiet'],
    description: 'An espresso bar hidden at the back of a plant shop. Sit among the monsteras. Get the cardamom latte.' },
  { id: 'g-gull', name: 'Gull Point Overlook', category: 'views', spot: on(8, 0, 'E', 0.85), by: 'u-priya', days: 28, tags: ['sunset', 'free', 'water'],
    description: 'Where Harbor St meets the bay. Park by the bollards and walk two minutes to the rocks. Best half an hour before sunset.' },
  { id: 'g-ramen', name: 'Paper Lantern Ramen', category: 'night', spot: on(6, 4, 'E', 0.3), by: 'u-sam', days: 25, tags: ['ramen', 'late night', 'no sign'],
    description: 'Twelve seats and no sign: look for the red paper lantern. Tonkotsu until 2am on Fridays and Saturdays.' },
  { id: 'g-books', name: 'Second Chapter Books', category: 'shops', spot: on(3, 3, 'N', 0.5), by: 'u-lena', days: 22, tags: ['books', 'basement', 'cat'],
    description: 'A basement bookstore under a tailor. Huge sci-fi section and a resident cat named Dewey.' },
  { id: 'g-murals', name: 'Birch Alley Murals', category: 'art', spot: on(1, 3, 'E', 0.5), by: 'u-maya', days: 20, tags: ['murals', 'free', 'photos'],
    description: 'A whole block of murals in the alley behind Canal St, repainted every summer by local artists.' },
  { id: 'g-steps', name: 'Hillcrest Steps Garden', category: 'nature', spot: on(4, 6, 'E', 0.5), by: 'u-priya', days: 18, tags: ['stairs', 'garden', 'view'],
    description: 'A public staircase lined with a neighbourhood garden. Climb to the top for a view over the rooftops.' },
  { id: 'g-donuts', name: 'Night Owl Donuts', category: 'night', spot: on(7, 5, 'N', 0.3), by: 'u-sam', days: 15, tags: ['donuts', 'late night'],
    description: 'Opens at 10pm and closes when they sell out. The maple bar is the move.' },
  { id: 'g-fish', name: 'Dockside Fish Shack', category: 'food', spot: on(9, 2, 'N', 0.6), by: 'u-marcus', days: 12, tags: ['seafood', 'outdoor', 'water'],
    description: 'Fish and chips on the pier. The halibut comes in that morning. Order at the window and eat on the dock.' },
  { id: 'g-grove', name: 'Cedar Grove Trailhead', category: 'nature', spot: on(2, 8, 'E', 0.3), by: 'u-priya', days: 10, tags: ['trail', 'dogs ok', 'free'],
    description: 'A short loop through old cedars right inside the city. 25 minutes, flat and dog friendly.' },
  { id: 'g-vinyl', name: 'Vinyl Hollow', category: 'shops', spot: on(5, 2, 'E', 0.5), by: 'u-lena', days: 8, tags: ['records', 'listening booth'],
    description: 'Records, cassettes and a listening booth. Dollar bin out front on weekends.' },
  { id: 'g-cinema', name: 'Rooftop Cinema at the Old Mill', category: 'night', spot: on(1, 1, 'N', 0.5), by: 'u-marcus', days: 6, tags: ['movies', 'summer', 'rooftop'],
    description: 'Summer movie nights on the roof of the old flour mill. Bring a blanket; popcorn is free.' },
  { id: 'g-pho', name: 'Steam & Basil Pho', category: 'food', spot: on(8, 6, 'E', 0.5), by: 'u-maya', days: 5, tags: ['pho', 'family run', 'strip mall'],
    description: 'Family-run pho in a strip mall. The broth simmers for 18 hours. Ask for the off-menu bún bò Huế.' },
  { id: 'g-market', name: 'Tram Depot Market', category: 'shops', spot: on(4, 8, 'N', 0.5), by: 'u-diego', days: 3, tags: ['market', 'weekends', 'dumplings'],
    description: 'A weekend market inside the old tram depot. Local bakers, makers and a great dumpling stall at the back.' },
  { id: 'g-ice', name: 'Little Iceberg Creamery', category: 'food', spot: on(6, 7, 'N', 0.5), by: 'u-maya', days: 1, tags: ['ice cream', 'dessert'],
    description: 'A tiny ice cream window with flavours like black sesame and honey lavender. The line moves fast.' },
];

type DriveSeed = {
  id: string; gem: string; by: string; from: [number, number]; factor: number; hour: number; hoursAgo: number;
  likes: number; title: string; description: string;
};

const DRIVES: DriveSeed[] = [
  { id: 'd-01', gem: 'g-tacos', by: 'u-diego', from: [6, 3], factor: 0.95, hour: 18.2, hoursAgo: 40 * 24, likes: 212,
    title: 'Best al pastor in the city, hidden in a laundromat', description: 'The window is around the back. Watch for the turn onto Mill St, it comes up fast.' },
  { id: 'd-02', gem: 'g-tacos', by: 'u-maya', from: [0, 5], factor: 0.9, hour: 12.5, hoursAgo: 9 * 24, likes: 48,
    title: 'Lunch run to Rosa’s from the west side', description: 'Coming from Alder Ave is easier. Parking on Mill St is free after 6.' },
  { id: 'd-03', gem: 'g-fern', by: 'u-lena', from: [1, 1], factor: 0.93, hour: 9.1, hoursAgo: 33 * 24, likes: 133,
    title: 'Coffee in a jungle: The Fern Room', description: 'Walk through the plant shop all the way to the back.' },
  { id: 'd-04', gem: 'g-gull', by: 'u-priya', from: [3, 5], factor: 0.92, hour: 19.6, hoursAgo: 28 * 24, likes: 341,
    title: 'Sunset at Gull Point (the drive is half the fun)', description: 'Harbor St runs all the way out to the water. Leave 30 min before sunset.' },
  { id: 'd-05', gem: 'g-gull', by: 'u-marcus', from: [5, 7], factor: 1.08, hour: 7.0, hoursAgo: 3 * 24, likes: 27,
    title: 'Sunrise version of Gull Point', description: 'Empty roads at 7am. Bay Blvd is the quick way across town.' },
  { id: 'd-06', gem: 'g-ramen', by: 'u-sam', from: [1, 7], factor: 0.97, hour: 23.4, hoursAgo: 25 * 24, likes: 188,
    title: 'Midnight ramen with no sign out front', description: 'Look for the red lantern on Market St, just past Hawthorn.' },
  { id: 'd-07', gem: 'g-books', by: 'u-lena', from: [7, 6], factor: 0.9, hour: 14.0, hoursAgo: 22 * 24, likes: 96,
    title: 'A bookstore in a basement (say hi to Dewey)', description: 'Stairs are next to the tailor shop door.' },
  { id: 'd-08', gem: 'g-murals', by: 'u-maya', from: [5, 0], factor: 0.94, hour: 11.0, hoursAgo: 20 * 24, likes: 75,
    title: 'Mural alley behind Canal St', description: 'Park on Canal St and walk the alley end to end.' },
  { id: 'd-09', gem: 'g-steps', by: 'u-priya', from: [8, 3], factor: 0.95, hour: 16.5, hoursAgo: 18 * 24, likes: 120,
    title: 'Secret staircase garden on Hillcrest', description: 'Easy to miss: the steps start between two houses.' },
  { id: 'd-10', gem: 'g-donuts', by: 'u-sam', from: [2, 2], factor: 1.0, hour: 22.3, hoursAgo: 15 * 24, likes: 159,
    title: '10pm donut run', description: 'Opens at 10. By 11:30 the maple bars are gone.' },
  { id: 'd-11', gem: 'g-fish', by: 'u-marcus', from: [4, 6], factor: 0.96, hour: 13.0, hoursAgo: 12 * 24, likes: 84,
    title: 'Fish and chips on the pier', description: 'Magnolia Ave along the water. Parking lot is behind the shack.' },
  { id: 'd-12', gem: 'g-grove', by: 'u-priya', from: [6, 5], factor: 0.92, hour: 10.0, hoursAgo: 10 * 24, likes: 66,
    title: 'Old-growth cedars without leaving the city', description: 'Trailhead is at the end of Summit St.' },
  { id: 'd-13', gem: 'g-vinyl', by: 'u-lena', from: [2, 6], factor: 0.93, hour: 15.2, hoursAgo: 8 * 24, likes: 58,
    title: 'Digging at Vinyl Hollow', description: 'Weekend dollar bin is worth it.' },
  { id: 'd-14', gem: 'g-cinema', by: 'u-marcus', from: [6, 6], factor: 1.05, hour: 20.1, hoursAgo: 6 * 24, likes: 143,
    title: 'Rooftop movie night at the Old Mill', description: 'Arrive by 8 to get a spot near the front.' },
  { id: 'd-15', gem: 'g-pho', by: 'u-maya', from: [2, 4], factor: 0.95, hour: 12.1, hoursAgo: 5 * 24, likes: 91,
    title: 'Strip-mall pho that beats everything downtown', description: 'Turn onto Hillcrest and it’s on your right.' },
  { id: 'd-16', gem: 'g-market', by: 'u-diego', from: [7, 3], factor: 0.94, hour: 10.4, hoursAgo: 3 * 24, likes: 64,
    title: 'Weekend market in the old tram depot', description: 'Dumplings at the back. Go before noon.' },
  { id: 'd-17', gem: 'g-ice', by: 'u-maya', from: [1, 4], factor: 0.92, hour: 15.8, hoursAgo: 26, likes: 37,
    title: 'Black sesame ice cream window', description: 'Small sign, long line, worth it.' },
  { id: 'd-18', gem: 'g-ramen', by: 'u-diego', from: [8, 8], factor: 0.98, hour: 21.0, hoursAgo: 14, likes: 22,
    title: 'Ramen after the game', description: 'From the north side, take Elm Ave down to Market St.' },
];

type ReviewSeed = [gem: string, user: string, verdict: Verdict, text: string, daysAgo: number];
const REVIEWS: ReviewSeed[] = [
  ['g-tacos', 'u-maya', 'worth', 'Al pastor is unreal. Bring cash!', 30],
  ['g-tacos', 'u-sam', 'worth', 'Went at 7:45 and they had just two trompos left. Still amazing.', 12],
  ['g-tacos', 'u-priya', 'okay', 'Good tacos, but the wait was 25 minutes.', 6],
  ['g-fern', 'u-maya', 'worth', 'Felt like a secret. The cardamom latte is perfect.', 20],
  ['g-fern', 'u-marcus', 'okay', 'Nice spot, small, hard to find a seat on weekends.', 9],
  ['g-gull', 'u-diego', 'worth', 'Brought my parents here, they loved it.', 15],
  ['g-gull', 'u-lena', 'worth', 'Bring a jacket, the wind off the bay is no joke.', 7],
  ['g-gull', 'u-sam', 'worth', 'Also great at night for stars.', 2],
  ['g-ramen', 'u-maya', 'worth', 'Rich broth, great egg. Only 12 seats so expect a wait.', 18],
  ['g-ramen', 'u-lena', 'okay', 'Tasty but very salty for me.', 5],
  ['g-books', 'u-priya', 'worth', 'Dewey the cat sat on my lap for 20 minutes.', 11],
  ['g-murals', 'u-diego', 'worth', 'Great for photos in the late afternoon.', 14],
  ['g-murals', 'u-sam', 'okay', 'Cool but some were being repainted.', 4],
  ['g-steps', 'u-lena', 'worth', 'Such a peaceful spot. The view at the top is a surprise.', 10],
  ['g-donuts', 'u-diego', 'worth', 'Maple bar changed my life.', 8],
  ['g-donuts', 'u-priya', 'skip', 'Sold out by the time I got there at 11:15.', 3],
  ['g-fish', 'u-maya', 'worth', 'Crispy, fresh and huge portions.', 7],
  ['g-fish', 'u-lena', 'okay', 'Good fish, the gulls are aggressive though.', 2],
  ['g-grove', 'u-marcus', 'worth', 'Took the dog, perfect short walk.', 6],
  ['g-vinyl', 'u-sam', 'worth', 'Found a first pressing in the dollar bin!', 5],
  ['g-cinema', 'u-lena', 'worth', 'Best date night spot in town.', 4],
  ['g-cinema', 'u-priya', 'okay', 'Fun, but the sound was a bit quiet.', 2],
  ['g-pho', 'u-diego', 'worth', 'The bún bò Huế is spicy and amazing.', 3],
  ['g-market', 'u-lena', 'worth', 'Dumpling stall alone is worth the trip.', 2],
  ['g-ice', 'u-sam', 'worth', 'Honey lavender, two scoops, no regrets.', 0.5],
];

type CommentSeed = [drive: string, user: string, text: string, hoursAgo: number];
const COMMENTS: CommentSeed[] = [
  ['d-01', 'u-maya', 'I drove past this place for years without noticing it.', 600],
  ['d-01', 'u-sam', 'Do they do vegetarian?', 300],
  ['d-01', 'u-diego', '@nightowl_sam yes, the mushroom ones are great.', 290],
  ['d-04', 'u-lena', 'That last turn onto Harbor St is so pretty.', 500],
  ['d-04', 'u-marcus', 'Went last night because of this. Thank you!', 40],
  ['d-06', 'u-maya', 'Wouldn’t have found it without the video, no sign at all.', 400],
  ['d-09', 'u-diego', 'Never knew this existed and I live 3 blocks away.', 200],
  ['d-10', 'u-lena', 'Is there parking at night?', 100],
  ['d-10', 'u-sam', 'Street parking on Juniper is easy after 10.', 95],
  ['d-14', 'u-priya', 'What are they showing this week?', 30],
  ['d-17', 'u-diego', 'Adding this to my list.', 10],
];

type MomentSeed = [drive: string, user: string, frac: number, text: string];
const MOMENTS: MomentSeed[] = [
  ['d-01', 'u-diego', 0.82, 'This turn onto Mill St comes up fast; stay in the right lane.'],
  ['d-01', 'u-maya', 0.97, 'The window is behind the blue door.'],
  ['d-04', 'u-priya', 0.55, 'Here you start seeing the bay.'],
  ['d-04', 'u-priya', 0.96, 'Park by the bollards on the right.'],
  ['d-06', 'u-sam', 0.93, 'Red lantern on your right. That’s it.'],
  ['d-09', 'u-priya', 0.95, 'The steps start between the green and the white house.'],
  ['d-11', 'u-marcus', 0.9, 'Turn into the lot right after the pier sign.'],
  ['d-14', 'u-marcus', 0.97, 'Entrance to the roof is the side door.'],
];

export function buildSeed(now = Date.now()): DB {
  const users: User[] = USERS.map((u, k) => ({ ...u, createdAt: now - (200 - k * 10) * DAY }));
  const me: User = { id: 'u-me', handle: 'you', name: 'New Scout', bio: 'Just getting started.', color: '#35d6ff', createdAt: now, isAdmin: true };
  users.push(me);

  const gems: Gem[] = GEMS.map((g) => ({
    id: g.id, name: g.name, category: g.category, description: g.description, tags: g.tags,
    spot: g.spot, location: spotLatLon(g.spot), address: spotAddress(g.spot),
    createdBy: g.by, createdAt: now - g.days * DAY, status: 'live',
  }));
  const gemById = new Map(gems.map((g) => [g.id, g]));

  const drives: Drive[] = DRIVES.map((d) => {
    const drive: Drive = {
      id: d.id, gemId: d.gem, userId: d.by, title: d.title, description: d.description,
      source: { kind: 'sample', from: nodeId(d.from[0], d.from[1]), driverFactor: d.factor, startHour: d.hour },
      duration: 0, distance: 0, hiddenStart: 300, baseLikes: d.likes,
      createdAt: now - d.hoursAgo * HOUR, status: 'live',
    };
    const tr = sampleTrackFor(drive, gemById.get(d.gem)!);
    drive.duration = durationOf(tr);
    drive.distance = tr.length;
    return drive;
  });
  const driveById = new Map(drives.map((d) => [d.id, d]));

  const reviews: Review[] = REVIEWS.map(([gemId, userId, verdict, text, daysAgo], k) => ({
    id: `r-${k}`, gemId, userId, verdict, text, createdAt: now - daysAgo * DAY,
  }));
  const comments = COMMENTS.map(([driveId, userId, text, hoursAgo], k) => ({
    id: `c-${k}`, driveId, userId, text, createdAt: now - hoursAgo * HOUR,
  }));
  const moments: Moment[] = MOMENTS.map(([driveId, userId, frac, text], k) => ({
    id: `m-${k}`, driveId, userId, text, t: +(driveById.get(driveId)!.duration * frac).toFixed(1), createdAt: now - 5 * DAY,
  }));

  return {
    version: DB_VERSION,
    meId: me.id,
    users, gems, drives, reviews, comments, moments,
    likes: [
      { userId: 'u-maya', driveId: 'd-04' }, { userId: 'u-sam', driveId: 'd-01' }, { userId: 'u-lena', driveId: 'd-06' },
    ],
    saves: [],
    follows: [
      { followerId: 'u-maya', followeeId: 'u-diego' }, { followerId: 'u-lena', followeeId: 'u-priya' },
      { followerId: 'u-sam', followeeId: 'u-maya' }, { followerId: 'u-priya', followeeId: 'u-marcus' },
      { followerId: 'u-diego', followeeId: 'u-maya' }, { followerId: 'u-marcus', followeeId: 'u-priya' },
      { followerId: 'u-me', followeeId: 'u-priya' },
    ],
    collections: [
      { id: 'col-latenight', userId: 'u-sam', name: 'Late-night Mallard Bay', description: 'Everything worth driving to after 10pm.', isPublic: true,
        gemIds: ['g-ramen', 'g-donuts', 'g-cinema'], createdAt: now - 7 * DAY },
      { id: 'col-water', userId: 'u-priya', name: 'By the water', description: 'Spots on or near the bay.', isPublic: true,
        gemIds: ['g-gull', 'g-fish'], createdAt: now - 9 * DAY },
    ],
    reports: [
      { id: 'rep-1', userId: 'u-lena', targetType: 'comment', targetId: 'c-1', reason: 'Spam', createdAt: now - 2 * DAY, status: 'open' },
    ],
  };
}
