# Gem Drive: product plan

*Working name.* A social app where people share dash cam drives to local hidden gems, so others can see the way there, find great places and talk about them.

---

## 1. The idea in one paragraph

Someone finds a great place: a taco truck, a quiet viewpoint, a used bookstore. They post the dash cam video of the drive there. The app trims it, blurs plates and faces, and plays it with a navigation overlay: route arrows on the road, street names, a minimap and the arrival point. Viewers watch the drive, read what people say about the place, save it, and tap **Take me there** to open directions in their own maps app. Over time the app becomes a living, video-backed map of the city's best spots.

**What makes it different from Google Maps or Yelp:** you *see the way there*, including the easy-to-miss turn, where to park and what the entrance looks like. The people who post are locals, not ads.

### Who it's for
- **Explorers:** want something new to do this weekend, near them.
- **Scouts:** locals who love finding spots and want credit and followers for it.
- **Newcomers:** just moved to the city and want to learn it fast.

---

## 2. Core concepts

| Concept | What it is |
|---|---|
| **Gem** | A place: name, location, category, photos, description, tags. Can have many drives. |
| **Drive** | One video post: dash cam clip + GPS track, ending at a gem. |
| **Scout** | A user who posts drives. Has a profile, followers and a reputation. |
| **Review** | A rating plus a comment on a gem ("worth the drive" / "it's okay" / "skip it"). |
| **Moment** | A comment pinned to a time in a drive ("1:32: the entrance is behind the gas station"). |
| **Collection** | A named list of gems ("Late-night food, east side"). Can be public or private. |

---

## 3. Features

### MVP: prove people want to watch and post drives
- Sign up / log in (email, Google, Apple).
- **Post a drive:** upload video + GPX → automatic trim, privacy blur and start-point trimming → pick or create the gem → add a title, category and description → publish.
- **Watch a drive:** video player with the live HUD overlay (arrows, speed, street, minimap), which can be switched off.
- **Gem page:** videos, details, map, reviews, **Take me there** (opens Google Maps, Apple Maps or Waze).
- **City map:** all gems as pins, with a category filter.
- **Feed:** newest and most-liked drives near you.
- Like, save, comment, follow.
- Report a post; basic moderation tools for you.

### Version 1: make it social and sticky
- Moments (comments pinned to a time in the video).
- Collections.
- Search: places, categories, neighbourhoods, scouts.
- Notifications: new comment, new follower, a new gem near you.
- Scout reputation and badges ("First to find", "10 gems").
- Speed up the boring parts of a drive automatically, and slow down near turns and arrival.
- Street names and speed limits from OpenStreetMap in the overlay.
- Share to TikTok, Instagram or YouTube: export a vertical clip with the overlay burned in.

### Later
- Read GPS embedded in dash cam files (GoPro, Garmin, Viofo), so no GPX upload is needed.
- "Gems along my route": plan a drive and see gems you pass.
- Themed weekly challenges ("best breakfast under $10").
- Business accounts for places (claim a gem, reply to reviews). This is a possible source of income.
- Several cities, with local moderators.

---

## 4. Screens

1. **Onboarding:** pick your city and the categories you like, and allow location access.
2. **Home feed:** vertical video cards (drive preview, gem name, distance from you, scout, likes). Tabs: *Near me / Following / Trending*.
3. **City map:** full-screen map with gem pins, category chips at the top and a bottom sheet with the selected gem.
4. **Drive player:** the video with the HUD overlay, a timeline with moment markers, like / save / share, and a button to go to the gem.
5. **Gem page:** cover photo, name, category, address, hours (optional), rating summary, all drives to this gem, reviews, **Take me there**.
6. **Post a drive** (step by step):
   1. Choose video and GPS file.
   2. Preview with automatic trim; adjust the start and end.
   3. Privacy check: preview of the blur, and confirm the start of the route is hidden.
   4. Pick the gem (search existing gems near the end point, or create a new one).
   5. Title, category, description, tags → Publish.
   6. "Processing…" status, with a notification when it's live.
7. **Profile:** scout stats, their drives, their collections, followers.
8. **Collections:** a list and a detail view, shown on the map or as a list.
9. **Search:** results for places, categories, scouts and neighbourhoods.
10. **Notifications.**
11. **Settings:** units, overlay on/off by default, privacy (how much of the route start to hide), account.
12. **Admin / moderation** (web only, for you): reported posts, remove content, ban users.

---

## 5. Technology

### Recommended stack

| Part | Choice | Why |
|---|---|---|
| **App** | **Next.js** web app first (works on phones as a PWA), then **React Native / Expo** for the app stores | The HUD you already have is JavaScript and canvas, so it drops straight in. One language everywhere. |
| **Backend, database, login, files** | **Supabase** (Postgres + Auth + Storage) | Free to start, handles accounts and permissions, and Postgres has **PostGIS** for "gems near me" map queries. |
| **Video hosting and streaming** | **Mux** or **Cloudflare Stream** | They convert uploads into adaptive streaming video and serve it fast. Building this yourself is a lot of work. |
| **Video processing worker** | **Python + ffmpeg + OpenCV**, with a small detection model (YOLO) for plates and faces | Runs the trim → blur → re-encode steps. Deploy as a container (Google Cloud Run, Render or Fly.io) fed by a job queue. |
| **Maps** | **MapLibre GL** with OpenStreetMap tiles (from MapTiler or Stadia), or Mapbox | Good-looking, cheap and customisable maps. |
| **Place data** | OpenStreetMap **Nominatim** (addresses, street names) and **Overpass** (speed limits); Google Places optional | Free sources first; add paid ones only if needed. |
| **Directions** | Deep links to Google Maps, Apple Maps and Waze | No need to build navigation; the app shows the *way*, the user's maps app drives them there. |
| **Notifications** | Expo push notifications / web push | |
| **Analytics and errors** | PostHog (analytics), Sentry (errors) | Both have free tiers. |

### An important design decision: draw the overlay in the player, not into the video
Store the **clean video plus the GPS track as data**, and draw the HUD live in the player, as the current prototype does. Benefits:
- No re-encoding to change the overlay; viewers can switch it off, change units and so on.
- New overlay features show up on old drives too.
- Moments and the map can stay in sync with the video.

Only burn the overlay into the video when exporting to TikTok, Instagram or YouTube.

### Video pipeline
```
Upload (straight to storage, resumable)
  → Worker: read GPS → trim the start/end of the route (default 300 m) → cut the video to match
  → Detect + blur license plates and faces
  → Optionally speed up straight, boring stretches
  → Send to Mux / Cloudflare Stream for streaming
  → Save the track (simplified JSON) + thumbnail → mark the drive "live" → notify the scout
```

### Main data tables
- `users`: profile, city, settings
- `gems`: name, category, location (PostGIS point), address, created_by
- `drives`: user, gem, video id, track (JSON), duration, distance, status (processing / live / removed)
- `reviews`: user, gem, rating, text
- `moments`: user, drive, time (seconds), text
- `likes`, `saves`, `follows`, `comments`
- `collections`, `collection_gems`
- `reports`: who reported what and why, and its status

---

## 6. Privacy, safety and moderation

These are not optional. They decide whether people trust the app.

- **Blur other people:** license plates and faces are blurred automatically before anything is public. The poster sees a preview first.
- **Hide where people live:** by default the first and last 300 m of every route are cut, both from the video and from the GPS track. The drive "starts" somewhere neutral. Never show the raw track.
- **Strip metadata:** remove GPS and device information from uploaded files.
- **Driving safety:** no recording or posting inside the app while moving. The rules ask people to mount the camera, not hold the phone. Remove videos that show dangerous driving.
- **Moderation:** report button everywhere, a review queue, and automatic checks for nudity and violence on thumbnails (cheap with existing APIs).
- **Location permission:** only used for "near me"; it works without it (pick your city manually).
- **Legal basics:** terms of service, privacy policy, a way to request removal, and age limit (13+, or 16+ in some countries). Check the local dash cam recording laws in the cities you launch in.

---

## 7. Order to build things

Estimates assume one person working part-time; they are rough.

> **Status (December 2026):** a working web prototype is in [`gem-drive/`](../gem-drive/README.md).
> It covers Phases 0, 1 and 3 and most of Phase 2, but everything is stored in the
> browser and runs on a fictional sample city. Still to do: Supabase login and
> storage (the database schema is written and tested), the processing worker
> (plate/face blur, server-side trimming), Mux, real maps and street data, and
> notifications. ✅ = done in the prototype, 🟡 = done in the prototype but needs
> the real backend.

### Phase 0: groundwork (done ✅ / 1 week)
- ✅ HUD overlay prototype (`dashcam-hud/`).
- ✅ Clickable prototype of the main screens with fake data, to test the idea with friends.
- Pick a name and check the domain and app-store availability.

### Phase 1: watch (2–3 weeks)
- ✅ Next.js app. 🟡 Supabase project and login (schema ready in `gem-drive/supabase/`).
- ✅ Gem and drive tables; 15 sample gems and 18 sample drives (fictional city).
- ✅ Feed, drive player with the HUD, gem page, city map.
- **Goal:** friends can browse and watch drives on their phones.

### Phase 2: post (3–4 weeks)
- 🟡 Upload flow (video + GPX), stored in the browser. Processing worker not built.
- 🟡 Hiding the start of the route (done in the browser). Plate and face blur not built.
- Mux / Cloudflare Stream integration; processing status and notifications.
- **Goal:** someone other than you can post a drive from start to finish.

### Phase 3: talk (2–3 weeks)
- ✅ Reviews, comments, likes, saves, follows.
- ✅ Moments in the player.
- ✅ Reporting and an admin page.
- **Goal:** a small invite-only group (20–50 people) in one city uses it for a month.

### Phase 4: grow (ongoing)
- ✅ Collections, search, scout badges. Notifications not built.
- Share-to-TikTok exports (good free marketing).
- Street names and speed limits from OpenStreetMap.
- Mobile app with Expo; App Store and Google Play.
- Open to the public in one city, then the next.

**Launch strategy:** start with **one city** and seed it yourself with 30–50 great gems before inviting anyone. An empty map is the biggest risk for an app like this.

---

## 8. How to know it's working

- Of the people who watch a drive, how many tap **Take me there**? This is the main sign the app is useful.
- How many new drives are posted per week, and by how many different scouts.
- How many people come back the following week.
- How many reviews say "I went because of this app."

---

## 9. Risks and open questions

| Risk / question | Idea |
|---|---|
| Not enough people own a dash cam | Also accept phone videos from a car mount; the GPS comes from the phone itself. |
| Video storage and streaming cost money | Cap drives at about 3 minutes after trimming; speed up boring parts; use the free tiers early on. |
| Empty map at launch | Seed one city yourself; invite local food and travel creators. |
| Popular "hidden gems" get crowded | Let places opt out; let scouts mark some gems "friends only". |
| Dash cams don't all export GPX | Start with GPX; add readers for the most popular camera brands in the Later phase. |
| Does a web app feel good enough on phones? | Test in Phase 1; move to Expo when the core is proven. |
