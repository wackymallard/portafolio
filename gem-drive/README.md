# Gem Drive (prototype)

A social app for sharing dash cam drives to the hidden gems in a city: watch
how to get to a place, with directions, speed and street names drawn over the
road, then read what people thought of it.

This is the web prototype of the plan in [`../dashcam-hud/PLAN.md`](../dashcam-hud/PLAN.md).
It runs entirely in your browser. There is no server or login yet.

## Run it

You need Node.js 20 or later.

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>.

Optional: to send video viewing analytics to Mux Data, copy `.env.example` to
`.env.local` and set `NEXT_PUBLIC_MUX_ENV_KEY` to your Mux environment key
(Mux dashboard → Settings → Environments). It's a public key: it ends up in
every visitor's browser and can't upload or change anything. Views of drives
that have a video then show up in Mux Data. Sample drives have no video, so they
don't report anything.

Optional: to host videos on **Mux Video**, set the four `MUX_` variables
described in `.env.example` (an access token and a signing key). They are
secret and only used on the server. With them set, posting a drive:

1. uploads the video from the browser straight to Mux, with signed (private)
   playback only;
2. once Mux has processed it, makes a clip without the hidden start of the
   route and **deletes the uncut upload**, which may show where the driver lives;
3. plays the clip in the drive player through a link the server signs, valid
   for 6 hours.

**Uploads need a passcode.** There's no login yet, so set `UPLOAD_PASSCODE`
too and give it only to people you want posting. The post page asks for it.
Without it, a deployed site doesn't upload to Mux at all (only `npm run dev`
works without one). The playback route still signs links for any drive, which
needs a login check once drives are stored on a server.
Without the keys, videos stay in the browser as before.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests for routing, tracks, GPX, trimming and the sample data |
| `npm run typecheck` | TypeScript check |
| `npm run build` then `npm start` | Production build |

## What's in it

| Screen | What you can do |
| --- | --- |
| **Feed** (`/`) | Drives sorted by Near me, Trending, Following or New; filter by category |
| **Map** (`/map`) | Every gem as a pin; tap one to see the routes people drove to it |
| **Drive** (`/drive/[id]`) | Player with the HUD overlay, like, save, share, report, follow the scout, comments, and "moments" pinned to points in the drive |
| **Gem** (`/gem/[id]`) | Details, reviews with a Worth it / Okay / Skip verdict, all drives there, map, "Take me there" links to Google Maps, Apple Maps and Waze |
| **Post** (`/post`) | Upload a GPX track and a video (or use a sample drive), set the GPS-to-video offset, hide the start of the route, pick or create the gem, publish |
| **Profile** (`/profile/[id]`) | Drives, gems found, collections, saved; edit your profile; badges; settings |
| **Search**, **Collections**, **Moderation** (`/admin`) | Search gems, drives and people; curated lists; handle reports and restore removed items |

You are signed in as "New Scout" (@you), who is also a moderator so you can try the moderation page.
**Settings → Reset demo data** on your profile puts everything back.

## What's real and what's simulated

| Part | Status |
| --- | --- |
| HUD overlay (turn arrows on the road, banner, speed, limit, ETA, minimap) | Real, drawn live in the player from the GPS track |
| GPX import, turn detection, street names, hiding the start of the route | Real, done in the browser |
| Likes, comments, reviews, follows, moments, collections, reports | Real logic, but saved only in **this browser** (localStorage and IndexedDB) |
| The city, places, people and drives | **Fictional.** "Mallard Bay" is a made-up grid city; sample drives are simulated and shown as a drawn road scene instead of video |
| Street names and speed limits for uploads | Only inside the sample city. Real cities need OpenStreetMap data |
| Plate and face blurring | **Not built.** The post page warns about this. It needs a server-side worker |
| Map | Real map engine (MapLibre), but drawn from the sample city's shapes: no basemap or text labels |
| "Near me" | Uses the centre of the sample city, not your location |
| Video viewing analytics (Mux Data) | Real, when `NEXT_PUBLIC_MUX_ENV_KEY` is set |
| Video hosting and the privacy cut on Mux | Real, when the `MUX_` keys are set. Tested against a fake Mux server, not the real one yet |
| Login, server storage, notifications | Not built |

## Glossary

The product plan ([`../dashcam-hud/PLAN.md`](../dashcam-hud/PLAN.md)) and the
code use different names for some of the same things:

| Plan word | In the code (`src/lib/data/types.ts`) | Database table | Where you see it |
| --- | --- | --- | --- |
| Gem | `Gem` | `gems` | Gem page, map pins |
| Drive | `Drive` | `drives` | Drive page with the player |
| Scout | `User` | `profiles` | Profile page, the scout card on a drive, follows |
| Review | `Review` (with a `Verdict`: worth / okay / skip) | `reviews` | Gem page; `verdictSummary()` shows "% worth the drive" on gem, drive and collection pages |
| Moment | `Moment` | `moments` | Drive page: pinned with the player's track time, clicking one seeks there |
| Collection | `Collection` | `collections`, `collection_gems` | Collection page, profile tab |

A Moment's time is in **track time**, not video time, so moments stay in the
right place when Mux cuts the hidden start off the video.

## How the code is laid out

```
src/
  app/                   pages (Next.js App Router)
  components/            HudPlayer, CityMap, DriveCard, buttons, nav
  lib/hud/track.ts       track model, route building, speed simulation, GPX, turn detection, trimming
  lib/hud/render.ts      draws the HUD and the road scene on a canvas
  lib/city/city.ts       the sample city: streets, routing, map shapes, street lookup
  lib/data/              types, sample data, the browser store, IndexedDB blobs
  lib/mux/server.ts      Mux API calls, upload -> trim -> ready steps, signed playback links
  lib/mux/client.ts      browser side of the upload
  app/api/mux/           the server routes that hold the Mux keys
supabase/
  migrations/0001_init.sql   the real database schema (Postgres + PostGIS)
  tests/                     security checks for that schema
tests/                 unit tests (core.test.ts, mux.test.ts)
```

The player keeps its own clock in track time. When a video covers that moment,
the video drives the clock and is drawn under the overlay; otherwise the drawn
road scene is shown. That is why sample drives work with no video, and why a
video shorter than its GPS track still plays to the end.

## Moving to a real backend

1. Create a Supabase project and apply `supabase/migrations/0001_init.sql`
   (`supabase db push`). It creates the tables, location search
   (`gems_near`), row-level security, and two storage buckets: `raw-uploads`
   (private to the owner) and `tracks` (public).
2. Replace the functions in `src/lib/data/store.ts` with Supabase queries.
   The pages only use the functions that store exports, so they shouldn't
   need to change much.
3. Build the processing worker. It reads a raw upload, blurs plates and faces,
   and sets the drive's status to `live`. (Cutting the hidden start on Mux is
   already done, in `lib/mux/server.ts`; blurring has to happen before the video
   reaches Mux, or Mux has to be given the blurred copy.) Users can't
   set that status themselves: a database trigger only lets the worker
   (service role) or a moderator change it.
4. Replace the sample city with OpenStreetMap: a vector basemap, and street
   names and speed limits for uploaded tracks.

### Testing the schema without Supabase

`supabase/tests/local_stubs.sql` fakes the parts of Supabase the schema needs
(roles, `auth.uid()`, storage tables) so you can check it on a local Postgres 16
with PostGIS:

```bash
createdb gemtest
psql -v ON_ERROR_STOP=1 -d gemtest -f supabase/tests/local_stubs.sql
psql -v ON_ERROR_STOP=1 -d gemtest -f supabase/migrations/0001_init.sql
psql -X -A -t -d gemtest -f supabase/tests/rls.sql
```

Every line the last command prints should start with `ok`. The checks cover
things like: an owner can't publish a drive that skipped processing, users
can't make themselves moderators, other people can't see your raw uploads or
saves, and moderators can remove content. Never apply the stubs file to a real
Supabase project.
