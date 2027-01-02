# HomeRadar: plan

A local-first app that shows a live floor plan of the house and where each
person is. It combines Bermuda BLE (which room a phone is in) with HLK-LD2450
mmWave radar (where a body is). Home Assistant is the data source. A bridge
add-on on the Raspberry Pi does the work and serves the apps over the local
network.

## Decisions so far

| Topic | Decision |
| --- | --- |
| Location | `HomeRadar/` folder inside this repo. The DaVinci project is untouched. |
| Household | Juan only (blue `#4C9EFF`). Orange `#F2994A` is kept as the colour for a second person. Unknown = dashed `#C9D1D9`. |
| Milestone 1 apps | Expo first. `apps/web` is a stub page until milestone 2. |
| Your floor plan | **You upload it in the app** (photo library or Files), set the scale from one wall you know, and drag rectangles over it to mark rooms. This replaces the hard-coded floor and moves the image half of the editor into milestone 1. |
| Demo data | "Try demo" uses a fictional sample house with fictional people, so your plan and name never ship inside the app (App Review sees the demo). "My house" uses your uploaded plan. |
| Cloud | None. No Supabase, no analytics, no crash reporting unless you opt in later. |
| M2: where the bridge runs | On your Mac first (`pnpm bridge`, token in `.env`); the Home Assistant add-on is packaged but tested later. |
| M2: pairing | QR code scanned in Expo Go (or the link pasted). The bridge announces itself with Bonjour; the app browses for it from milestone 7. |
| M2: Bermuda states | Not checked yet. The bridge accepts area names, area ids and Bermuda's area attributes, treats unknown/unavailable/not_home as "no room", and the app shows the raw value so we can check together. |
| M2: web dashboard | Moved later. Milestone 2 is phone only; `apps/web` stays a placeholder. |
| M2: bridge demo mode | Removed. The bridge always talks to a Home Assistant; `fake-ha` stands in for yours in tests. |
| M2: rooms ↔ areas | Pulled forward from milestone 3: a room matches the area with the same name, or the area you pick in the room editor. |
| M2: radars | Listed with raw targets on the Sensors tab. They join the map in milestone 3, once placed. |
| M2: setup page access | Only from the computer running the bridge (checked by address and Host header), or through Home Assistant's ingress for the add-on. |
| M3: units | Feet and inches (your answer). The app starts with the unit of the phone's region and has a switch; everything is stored in millimetres. |
| M3: floor plans | You'll draw them yourself, so drawing on a measured grid is the main way (1 ft squares, 5 ft lines, corners snap every 6 in). Tracing a picture still works. |
| M3: room shapes | Any shape: rooms are polygons (up to 48 corners). Rectangles stay a one-drag shortcut, with width and depth you can type. |
| M3: radar mounting | On a wall, facing into the room (your answer). Tapping places a radar on the nearest wall and turns it to face in; any angle is still possible. |
| M3: radar left/right | The LD2450's x sign as ESPHome reports it is assumed, not checked on real hardware. Each radar has a **Left and right** switch for when it's mirrored. |
| M3: shared plan | The bridge keeps the plan and its pictures; every paired phone gets them. A phone that edits offline shares its changes on reconnect. If two phones changed it, the second one asks which to keep: no silent merging. |
| M4: hardware | None yet (your answer). Fusion is built and tuned against the simulator and the pretend Home Assistant, to be checked again when the Pi and radars arrive. |
| M4: where fusion runs | On the bridge, once per update, so every phone shows the same dots. Phones get them as `tracks` in `live`. The demo runs the same code in the app. |
| M4: naming rule | Strict (your answer): a body gets a person's name only in the room their phone says. Anyone else is a "?" dot. Leaving your phone in another room makes you "phone only" there and your body "?". |
| M4: pets | A medium or large dog (your answer), which an LD2450 sees. Unknown dots are called "Person or pet", and the People tab has **Show as "Person or pet"** / **Hide** (stored on the phone). |
| M4: sitting still | The dot stays where the radar last saw you, marked "Last seen by radar · Still for 12 min", while your phone says that room (your answer). |
| M5: how long history is kept | 30 days (your answer), changeable with `HISTORY_DAYS` or the add-on's `history_days` (1–365). From M8 the plan decides (24 hours, 30 or 90 days) and those settings are only a cap. |
| M5: what is recorded | Room visits only (your answer): who, which room, from when to when. No positions, no paths. Stays under 30 s are walking through and aren't recorded. |
| M5: who is recorded | Household members only (your answer): people with a phone on the bridge. "Person or pet" dots aren't recorded. |
| M5: going up or down a floor | The map stays on the floor you picked, and the floor tabs show how many people are on each (your answer). |
| M5: where history is kept | One JSON-lines file per day on the bridge instead of SQLite: nothing to compile for the Pi, easy to read and to delete by day, and small (a busy day is tens of KB). Phones ask for a day at a time and don't store it. |
| M6: relay | A Cloudflare Worker with a Durable Object, on your own free Cloudflare account (your answer), deployed from the Mac with `pnpm relay:deploy`, and off until you turn it on on the setup page. The bridge connects out, so no router changes. |
| M6: what the relay can read | Nothing: it forwards the same encrypted frames as the Wi-Fi connection, and the keys stay on the phones, screens and bridge. It sees addresses, timing and sizes (see `PRIVACY.md`). |
| M6: what works away from home | Everything (your answer): the map, Who's home, Activity, and editing the plan, from the phone app. |
| M6: dashboard | All floors at once, Who's home and Today's activity (your answers), no plan editing. It's the Expo app's web build (`app/dashboard.tsx`), not a separate Next.js app, so the map is the same code as on the phone. The Next.js placeholder in `apps/web` was removed. |
| M6: dashboard screens | iPad on the wall, Android or Fire tablet, a computer at home, a computer away (your answers). The bridge serves the dashboard at home (`:8099/app/dashboard`), the relay serves it anywhere (`https://…/app/dashboard`). |
| M6: screens are read-only | A screen is paired from **Wall screens → Pair a screen**, gets a key of its own like a phone, and can't change the plan, upload pictures or delete history. The phone app refuses a screen's code. |
| M6: keeping a screen on | Over https (the relay's address) the dashboard asks the browser to keep the screen on (Wake Lock). Over the bridge's http address browsers don't allow that, so the tablet's own setting does it. From 11 PM to 6 AM the screen dims; a tap brightens it for 2 minutes. |
| M6: subscriptions | Remote access wasn't gated in M6: it ran on your own Cloudflare account. M8 added the shared relay, which is gated; your own relay still isn't. |
| M7: builds | Expo's build servers (EAS, your answer), for the App Store and Google Play (your answers). Store settings that the build servers need are in `apps/mobile/release.json` (committed, nothing secret), since they don't get `.env`. The bundle ID is picked later (your answer); only store builds refuse the placeholder. |
| M7: Apple account | You're enrolling in the Apple Developer Program. Until then: Android development builds and the iOS Simulator build. |
| M7: icon | Design A, the house with radar rings (your pick of three). Drawn from SVG by a script, so it can be redrawn. App Store icons have no transparency. |
| M7: pairing | Approve on the setup page (your answer): numeric comparison like Bluetooth, with a commitment so a device in the middle can't force matching codes. The QR code and typing the address still work. Requests through the relay are refused. |
| M7: discovery | An Expo module inside the app (`apps/mobile/modules/bridge-discovery`): NWBrowser on iOS, NsdManager on Android. Expo Go and the web build don't have it and pair by address. |
| M7: privacy | Still "Data Not Collected" (Apple) and "No data collected" (Google): exact answers in `PRIVACY.md`, policy in `PRIVACY-POLICY.md`. Export compliance is left for you to answer at upload. |
| M8: tiers | Free: live map, 24 hours of history. Plus: 30 days + remote access. Pro: 90 days + remote access (your answers). No device caps. Prices, periods and trials are set in the store consoles. |
| M8: who's paid | Everyone on the bridge (your answer). The bridge makes a random account secret; its hash (`hr_…`) is the RevenueCat App User ID. No sign-up. |
| M8: who checks | The phone that buys tells the bridge (encrypted); phones keep it current while connected. The shared relay asks RevenueCat's REST API with your secret key (a Cloudflare secret) and refuses unpaid bridges (HTTP 402, close code 4402). The relay works the account ID out from the bridge's token, so it can't be spoofed. |
| M8: relay | One shared relay run by you for everyone (your answer), the same code as M6 with `REVENUECAT_SECRET_KEY` set. A relay without the key checks nothing (your own, or for development). |
| M8: when a plan ends | Phones see 24 hours at once; the bridge keeps the rest 7 days (your answer), or up to 30 days if a renewal was due and hasn't been confirmed, then trims to 24 hours. A plan that disappears (refund, moved to another bridge) gets the same 7 days. |
| M8: privacy | Purchase history and a user ID (the account ID), linked, not tracking, app functionality, on both stores. Exact answers in `PRIVACY.md`. RevenueCat's SDK is set to send no device identifiers, no diagnostics, no ad events, and is only set up when Plans is opened or the bridge has a plan. |
| M9: Home Assistant first | The Pi runs Home Assistant OS with Bermuda, ESPHome Device Builder and the HomeRadar app (your answer). A kit for people without Home Assistant, with its own Pi software, is a separate later project. Design: `docs/superpowers/specs/2027-01-02-pi-and-room-sensors-design.md`. |
| M9: radar readings | The room program sends ESPHome's `xy` text sensor per target (`"x,y"` from one radar frame, or `NA`), so x and y can't come from different moments. The bridge prefers `_target_N_xy` and still reads `_x`/`_y` from anyone's own YAML. |
| M9: reading rate | 250 ms per target (`throttle_with_priority` 250 ms, `NA` sent at once, `timeout` 1 s): about 4 readings a second per person. ESPHome's default is 1 s. Radar readings are kept out of Home Assistant's recorder (guide step 8). |
| M9: room box | Espressif ESP32-DevKitC-32E (ESP32-WROOM-32E), `board: esp32dev`: its pins come soldered (your choice, over the D1 Mini, which needs soldering). The LD2450 on IO16 (RX) and IO17 (TX), 256000 baud, ESP-IDF. Each room's file names the board, so it works with the room program released in 0.9.0. A shared package (`esphome/homeradar-room.yaml`) pulled by a short per-room file, so fixes reach every box at its next install. |
| M9: Bluetooth | Each room box is a passive Bluetooth proxy (`active: false`): it listens for Bermuda, never connects. It counts adverts heard per minute for the setup page. The radar's own Bluetooth is turned off after its firmware check. |
| M9: how the app is installed | From this repository's `homeradar-release` branch (`https://github.com/wackymallard/portafolio#homeradar-release`), built by `pnpm release:pi` and pushed only when you say so. The branch holds just the app (`homeradar_bridge/`) and the room program (`esphome/`). The Dockerfile names its own base image (Supervisor 2026.04 dropped `build.yaml`). |
| M9: iPhone | The guide's path: the IRK from Keychain Access on a Mac with the same iCloud account, then Private BLE Device, then Bermuda tracks that device. IRK Capture on a board as the fallback; Android linked to Home Assistant's docs. |
| M10: the kit, step 1 | The bridge can read the room boxes itself, without Home Assistant (`BRIDGE_STANDALONE=true`), under the names Home Assistant would use, so fusion, health and plans are unchanged. Off by default and not in the Home Assistant app. Path and state: `docs/KIT.md`. |
| M10: the kit, step 2 | The bridge recognises phones by their IRK and picks the room from how strongly each box hears them, written as the same `_phone_area` sensor Bermuda would give. It only asks boxes for Bluetooth once a phone is added, because ESPHome gives it to one listener and would cut off Bermuda. |
| M10: the kit, step 3 | A setup code makes the first phone an owner, which sets up boxes, people and other phones from the app, at home only. The code's secret proves both sides in the existing pairing exchange, never travels, and is deleted once used. The Pi can get a phone's key by Bluetooth pairing, through a separate helper that needs root, so the bridge itself doesn't. |
| M10: the kit, step 4 | Every kit box runs one program with no Wi-Fi or key in it; its own key is written beside it when it's made and printed on its sticker. The app scans the sticker, and the Pi passes the Wi-Fi to the box over Bluetooth (Improv, which isn't encrypted). The bridge sends updates, only when an owner asks and only to boxes made this way. |
| M10: the kit, step 5 | A Raspberry Pi 5 card built with rpi-image-gen: the system twice, read-only, with data kept apart. Signed updates go to the spare copy and are kept only if they work (`kit/card`). The Pi puts up its own Wi-Fi until it knows the home's, and the power button resets it. What needs root is in one program, which the bridge asks over a socket. |

## Repository layout

```
HomeRadar/
  package.json            pnpm workspace root, Turborepo scripts
  pnpm-workspace.yaml
  turbo.json
  tsconfig.base.json
  .env.example            every setting, no real values
  README.md               setup, running, finding your entity names
  docs/
    PLAN.md               this file
    PRIVACY.md            data inventory for Apple's privacy label
    PROTOCOL.md           phone <-> bridge pairing and messages
  packages/core/          pure TypeScript, no React, no Node-only APIs
    src/geometry/         points, polygons, centroids, point-in-polygon
    src/plan/             Floor, Room, RadarSensor, Person types + fixtures
    src/motion/           render interpolation, trails, Walking/Still status
    src/simulator/        seeded, deterministic house simulator
    src/protocol/         bridge <-> client message types, versioned
    src/secure/           pairing links, handshake, encrypted channel (M2)
    src/home/             Home Assistant parsing, rooms <-> areas (M2)
    src/connection/       HomeConnection, DemoConnection, LocalBridgeConnection
    src/entitlements/     free / Plus / Family feature flags
    src/theme/            design tokens shared by every app
    src/units/            feet and inches / metres: reading and showing lengths (M3)
    src/sync/             the shared plan, pictures by SHA-256, PlanSync (M3)
    src/transform/        radar -> plan coordinates (M3)
    src/fusion/           Bermuda + radar fusion          (milestone 4)
    src/smoothing/        deadband + EMA / Kalman         (milestone 4)
  apps/mobile/            Expo SDK 58, Expo Router, TypeScript (main product),
                          and the wall-screen dashboard in its web build (M6)
  apps/bridge/            Node 22 service + the HomeRadar app for Home Assistant (addon/)
  apps/relay/             Cloudflare Worker + Durable Object for remote access (M6)
  esphome/                the room box program and a room's own file (M9)
  scripts/release-pi.mjs  builds the homeradar-release branch (M9)
```

## Core data model

All geometry is in **millimetres**, per floor, origin at the top-left of the
plan, x to the right and y down (the same as the screen). The renderers scale
with an SVG `viewBox`, so the stored numbers stay real-world and the radar's
mm readings need no unit conversion.

```ts
Floor        { id, name, level, widthMm, heightMm, image?, drawn?, rooms, sensors }
FloorImage   { uri, widthPx, heightPx, mmPerPx, calibrated, hash?, bytes? }
Room         { id, name, haAreaId?, polygon: Point[] }   // a rectangle is 4 points
RadarSensor  { id, roomId, entityPrefix, pose: { x, y, rotationDeg },
               flipX, rangeMm, fovDeg }                   // e.g. "sensor.kitchen_radar"
                                                          // rotation 0 = +x, clockwise on screen
Person       { id, name, initial, color, phoneAreaEntity } // e.g. "sensor.juan_phone_area"
Track        { id, personId | null, floorId, roomId, position,
               source: "phone+radar" | "radar" | "phone",
               motion: { state: "walking" | "still", since },
               held? }                                    // true: where the radar last saw them
Snapshot     { ts, tracks: Track[] }
```

## Data pipeline

The bridge and the app's demo mode run the same core code:

```
Home Assistant states ──┐
  (or the simulator)    ├─> normalise ─> transform ─> fuse ─> smooth ─> status ─> Snapshot ─> clients
floor plan config ──────┘
```

Clients only ever receive `Config` (floors, rooms, people) and `Snapshot`
messages. They never see Home Assistant entities or the token.

## Sensor fusion (milestone 4)

`packages/core/src/fusion`, run by the bridge on every update it sends (and
by the app for the demo).

1. **Readings on the plan.** For a sensor at `s` facing `θ` (degrees, 0 =
   towards +x, clockwise because y points down): forward `f = (cos θ, sin θ)`,
   right `r = (−sin θ, cos θ)`. A target at radar `(x, y)` lands at
   `s + y·f + x·r`; `flipX` mirrors x. A reading of `(0, 0)` means "no
   target" and is dropped. Readings outside every room are dropped (with
   300 mm allowed for walls). A reading in a room whose own radar covers that
   spot is left to that radar, so a radar seeing through a doorway doesn't
   make a duplicate. Readings of two radars within 300 mm are one body.
2. **Tracking bodies.** Each reading goes to the body whose path it best
   continues: where the body would be now if it kept walking the same way
   (looking ahead 1 s at most), within 700 mm plus 2.5 mm per ms since it was
   last seen (2.5 m at most), nearest first. A body is kept 3 s after its
   last reading, so a dropout doesn't change who it is. Only new readings
   count, not a value Home Assistant still holds.
3. **Names, by phone room only.** A body is named after a person only in the
   room their phone says. When a phone arrives in a room it takes the body
   that came in about 4 s earlier (Bermuda is late), not one that has been
   there all along (the dog). A named body that walks out keeps its name for
   20 s while Bermuda catches up, but loses it at once when the phone reports
   another room, or when another person's phone says the body's room and
   they came in together.
4. **Sitting still.** When the radar loses a named body in its phone's room
   (the LD2450 misses people who don't move), the dot stays there while the
   phone stays in that room. A reading within 70 cm of the spot is them
   getting up, unless it continues another body's path at least 30 cm
   better (a dog walking past). Otherwise a body within 1.5 m of the spot
   takes the name back, but never one the radar was seeing while it still
   saw them.
5. **Phone only.** Someone whose phone is in a room where no body is theirs
   is drawn at the room's centre.
6. **Unknown.** Any other body seen twice is a "Person or pet" dot, hidden
   1 s after the radar last saw it (still tracked, so it can't take a name).
7. **Smoothing and status.** Moves under 150 mm are ignored, then an
   exponential moving average with a 300 ms time constant; jumps over 2.5 m
   are taken at once (the app then moves the dot without a trail). Walking
   while moving; "Still for X min" after 4 s within 40 cm.

How well it does, on simulated sensors (5% of readings missed, ±40 mm
noise, Bermuda 4 s late):

| Measure | Demo house: 2 people + a visitor, 12 runs of 10 min | Pretend Home Assistant: Juan + a dog, 150 s in the browser |
| --- | --- | --- |
| Person's dot within 60 cm of them, once their phone shows the right room | 95% | 100% (within 90 cm) |
| The same, counting the seconds Bermuda is late | 86% | |
| A "?" dot with nobody to explain it | 0.6% of the time | never two dots for the dog |

With the demo house's people also going up and down the stairs (milestone
5, 40 runs of 10 min), the dot was within 60 cm 96% of the time once the
phone showed the right room (95% on one floor), 83% counting Bermuda's
lag (86%), and an unexplained "?" showed 1.0% of the time (0.75%). After
the stairs the dot was on the wrong floor 1.7% of the time: the seconds
before Bermuda moves the phone to a room upstairs.

Tried and dropped after measuring: keeping a body for the person who just
left a room (worse), and a looser hold for people lost on their way out (no
better). The rules for Bermuda's lag, for the phone moving elsewhere and for
predicting where a body walks next each made a measurable difference.

Known limits:
- Someone walking in from a room without a radar is a "?" for the few
  seconds until Bermuda catches up (the strict rule).
- Two bodies that meet, or one that walks through the spot where someone
  sat, can swap names. The phone corrects it when it changes room.
- If Bermuda flickers between two rooms, the dot can turn "?" and back.
- Two people in a room, one resting out of the radar's sight: if the other
  walks in just before their phone catches up, the resting person's place
  can be given away, and when they get up they show as a "?" for a few
  seconds until their phone sorts it out. Rare in the simulation (most of
  the 1.0% above), not fixed yet.
- Every number above was tuned on simulated sensors. Real LD2450s and
  Bermuda may need retuning.

## Client connection layer

```ts
interface HomeConnection {
  readonly kind: "demo" | "local" | "relay";
  readonly status: "idle" | "connecting" | "live" | "error";
  connect(): Promise<void>;
  disconnect(): void;
  // config, snapshot, status, and (live only) bridge: raw Home Assistant values and errors
  subscribe(listener: (event: ConnectionEvent) => void): () => void;
}
```

- `DemoConnection` (milestone 1): runs the simulator in the app, no network.
- `LocalBridgeConnection` (milestone 2): WebSocket to the bridge on the LAN.
  Since milestone 6 it also reaches the bridge through the relay: it tries
  the home addresses, then the relay, remembers which worked, and moves back
  home when it can. The handshake and encryption are the same on both
  routes, so there's no separate relay class, and the UI only shows
  "Live · remote".

## Bridge, pairing and discovery (milestone 2)

- **Home Assistant access.** As an add-on with `homeassistant_api: true` the
  bridge gets a Supervisor token, so **you don't need to make a long-lived
  token** in production. On a computer, `HA_URL` and `HA_TOKEN` come from
  `.env`. The token is never sent to phones and never logged.
- **Live data.** Home Assistant's WebSocket API: `get_states` and the area,
  device and entity registries at start (reloaded when a registry changes),
  then `subscribe_entities` filtered to the people's Bermuda sensors and the
  radars' target sensors. Pings every 30 s; reconnects with backoff.
- **Discovery of entities.** Phones: `sensor.*_area` entities (only Bermuda's
  when the entity registry says which platform each comes from). Radars:
  sensors named `<prefix>_target_<1-3>_<x|y>`, grouped by prefix and named
  after their device.
- **People.** Added on the bridge's setup page by picking a Bermuda sensor;
  stored in `bridge.json` with a colour from the palette.
- **Pairing.** The setup page ("Pair a phone", called "Pair with a QR code"
  from milestone 7, when pairing by approval was added) makes a new phone id and a
  random 256-bit key, and shows them as a QR code:
  `homeradar://pair?v=1&b=<bridge id>&n=<name>&h=<ip>,<name>.local&p=<port>&d=<phone id>&k=<key>`.
  An unused code expires after 15 minutes. Phones can be removed on the same
  page, which also drops their connection at once.
- **Auth and transport.** The bridge sends a random challenge; the phone
  answers with an HMAC-SHA256 proof over both nonces and both ids, and the
  bridge proves itself back the same way, so the key never crosses the
  network and a fake bridge can't pass. Both derive a session key (HKDF), and
  every later message is encrypted with XChaCha20-Poly1305 (`@noble/ciphers`,
  pure JS, runs in React Native) with a sequence number against replays.
  React Native cannot easily pin a self-signed TLS certificate, which is why
  the encryption lives in the app layer rather than in TLS. Details in
  [`PROTOCOL.md`](PROTOCOL.md).
- **Discovery of the bridge.** It announces `_homeradar._tcp` with Bonjour.
  The app doesn't browse for it yet (that needs a native module, so a
  development build, not Expo Go); the pairing code carries the bridge's IP
  and `.local` name instead, and the app tries them in turn.
- **History** (milestone 5): `history/YYYY-MM-DD.jsonl` in the bridge's
  data folder (`/data` in the add-on), one visit per line, filed by the day
  it started (UTC). `history/ongoing.json` holds visits still going on,
  saved every minute and on shutdown, so a restart doesn't lose or repeat
  them. Old days are deleted hourly. Details in [`PROTOCOL.md`](PROTOCOL.md#5-activity-history-milestone-5).
- **iOS and Android config.** `NSLocalNetworkUsageDescription`,
  `NSBonjourServices: ["_homeradar._tcp"]`, `NSAllowsLocalNetworking`,
  `NSCameraUsageDescription`; microphone removed; Android
  `usesCleartextTraffic` for the local `ws://` connection.

## Subscriptions (milestone 8)

`packages/core/src/subscription` holds the tiers and the rules, shared by the
app, the bridge and the relay:

| Feature | Free | Plus | Pro |
| --- | --- | --- | --- |
| Live map, all floors | yes | yes | yes |
| Activity history | 24 h | 30 days | 90 days |
| Remote access through the shared relay | no | yes | yes |
| Paired devices | no limit | no limit | no limit |

The bridge stores `{tier, expiresAt, renews, checkedAt}` and works out
`subscriptionState` from it and the time: active, ended (between the end and
the deletion date) or free; how many days it keeps; how many phones see.
Phones get it in `hello` and a `subscription` message, and send
`subscription_report` after a purchase. RevenueCat entitlements `plus` and
`pro` become a report with `reportFromEntitlements` (Pro beats Plus, active
beats ended). The draft's "Family" tier is Pro, and its device caps were
dropped.

## Privacy

`docs/PRIVACY.md` lists every piece of data, where it lives, and whether it
leaves the house. By default nothing leaves the local network. Apple's label
counts data the developer or third parties can access; data that only travels
between your phone and your own bridge is not "collected", and neither are
the encrypted frames the relay forwards (the reasoning is in `PRIVACY.md`).
From milestone 8, RevenueCat's purchase history and the account ID are, and
the label says so.

## Milestones

### 1. Setup, simulator, uploaded floor plan, live map (done)

- pnpm + Turborepo workspace, shared `tsconfig`, `.env.example`, README.
- `packages/core`: geometry, plan types, a fictional sample house for the
  demo, plan-editing helpers (scale calibration, rectangle rooms, which rooms
  touch and where the doorways are, routes between rooms), theme tokens,
  simulator, render interpolation and trails, Walking/Still status, protocol
  types, `HomeConnection` + `DemoConnection`, entitlements stub. Vitest tests
  for all of it.
- **Floor plan upload** in the app, per floor:
  1. pick a PNG or JPEG (photo library or Files; large images are scaled down
     to 3000 px on the long side),
  2. drag two pins onto the ends of a wall you know and type its length, which
     sets millimetres per pixel,
  3. drag rectangles over the image to mark rooms, name them, rename or
     delete them,
  4. save. The image and plan stay on the phone (app documents folder).
  Your plan is then the map in "My house" mode, with simulated Juan walking
  through your own rooms until milestone 2 brings real data. Rooms are traced
  by hand: automatic room detection from an image is not reliable enough.
  PDF plans: take a screenshot or export a PNG first. A white plan with dark
  lines is recoloured to match the dark theme; a "Plan: dark / original"
  switch on the map turns that off if it looks wrong on a device.
- `apps/mobile`: welcome screen with **Try demo**, **Set up my house** (the
  upload above) and a disabled "Pair with bridge" for milestone 2, bottom tabs
  Map / People / Activity / Sensors.
  Map tab: SVG plan, room tint for occupied rooms, dots with initials that
  glide between positions, short fading trails, dashed grey "?" dot for
  radar-only, "phone only" marker at the room centre, floor switcher
  (Basement / Upper show an empty state), pause / resume, legend, and the
  Who's home list. Inter + Space Grotesk, dark theme, 390 px first,
  `prefers-reduced-motion` turns off gliding and trails. iOS privacy strings
  in `app.config.ts`. People / Sensors show the fixture read-only, Activity
  is an empty state.
- `apps/web`: Next.js stub page in the same theme that imports `core`, to
  prove the workspace wiring (removed in milestone 6: the dashboard is the
  Expo app's web build).
- `apps/bridge`: add-on skeleton (`config.yaml`, `Dockerfile`), `/health`, and
  a WebSocket that streams simulated snapshots, to try the protocol early.
- The simulator: Juan walks between rooms on a door-to-door path, rests for
  a while (the radar then loses him, so he shows as "phone only"), and an
  unknown visitor appears now and then (radar only).

### 2. Real Home Assistant connection through the bridge (done)

- Bridge: Home Assistant WebSocket client, entity and area discovery, setup
  page (people, pairing QR, paired phones, what was found), per-phone keys,
  encrypted WebSocket for phones, Bonjour announcement, `/health`, and a
  pretend Home Assistant (`fake-ha`) for tests and for trying it without
  yours. Add-on files updated (options: name, public host).
- Core: pairing links, handshake and encrypted channel; protocol v2; Home
  Assistant parsing (Bermuda states, radar frames); rooms ↔ areas;
  `LocalBridgeConnection` with reconnects, several addresses, and clear error
  states.
- App: Pair with bridge (camera scanner or pasted link, saved in the
  Keychain), live map with a status chip, Who's home says why someone isn't
  on the map, room ↔ area picker and area-name suggestions in the editor,
  raw Bermuda values on People and raw radar targets on Sensors.
- Moved out: the web dashboard (later), Bonjour browsing in the app
  (development build), testing the add-on on the Pi.

### 3. Floor plan editor, sensor placement, coordinate transform (done)

- Core: feet and inches (parsing `12' 4"`, showing `12 ft 4 in`), polygon
  rooms (add, move and delete corners, move a room, resize a rectangle,
  crossing walls refused), snapping (grid, walls, corners, lining up),
  drawn floors with a size you can change, the radar transform (an LD2450
  reading to a point on the plan, with rotation and mirroring), wall
  placement for radars, and `PlanSync`, which decides whether to share,
  take or ask.
- Bridge: keeps the plan (`plan.json`, with a revision number) and its
  pictures (`plans/`, named by SHA-256), refuses saves based on an old
  revision, sends the plan to every phone, and shows it on the setup page
  with a **Clear shared plan** button. The pretend Home Assistant plays a
  32 × 24 ft sample house with four radars, drawn in
  `docs/sample-plan.png`.
- App: a new editor with zoom and pan. New floors start on a grid or from a
  picture; steps are Scale or Size → Rooms → Radars. Rectangle, Any shape and
  Select and edit tools; typed sizes in feet and inches. Radars are placed by
  tapping, then dragged and turned, with their cone and live readings. Raw
  readings on the map; placement on the Sensors tab; sharing status and
  conflict choice in the plan list. Area names are remembered for editing
  away from home, and renaming a room keeps its area.
- Moved out: turning radar readings into people (milestone 4), checking the
  left/right sign on a real LD2450 (needs your radars).

### 4. Fusion, smoothing, unknown-person handling (done)

- Core: `FusionEngine` (the rules above), smoothing, tracks with `held`, the
  simulator's raw mode (noisy LD2450 readings in sensor coordinates, missed
  readings, late Bermuda rooms), so the demo runs through the same fusion,
  and simulated tests of the whole thing.
- Bridge: runs fusion on the shared plan with every update, wakes itself
  when a dot expires, and sends `tracks`. The pretend Home Assistant has a
  dog in the living room, Juan sitting on the sofa long enough for the radar
  to lose him, several targets per radar and missed readings.
- App: fused dots on the map ("Phone + radar", "Last seen by radar", "Radar
  only", "Phone only"), "Person or pet" for unknown dots with a Show/Hide
  setting, raw readings behind a **Readings** button, dots that jump move
  without a trail.
- Moved out: checking the numbers on real radars and Bermuda (needs your
  hardware).

### 5. Activity history and multiple floors (done)

- Core: room visits (`VisitRecorder`: a visit starts after 30 s in a room,
  dated from walking in; unseen or passing through for a moment doesn't
  end it), the history messages, day ranges and totals, and made-up past
  days for the demo. The simulator walks people between floors by the
  stairs (the room named stairs, landing or hall), and the fusion tests run
  with them.
- Bridge: records visits from the live data (the room of the person's dot,
  or else their phone's area), keeps them in daily files for 30 days,
  survives restarts (visits still going on are saved every minute), answers
  phones a day at a time, and deletes on request (from a phone or the setup
  page, which also shows how many are stored). Removing a person deletes
  their visits. The pretend Home Assistant has an upper floor: Juan goes up
  to the loft (radar) and the guest room (no radar).
- App: the Activity tab. Pick a day (back 30 days) and a person. Time in
  each room as bars, most first, and a timeline of visits with "Away or not
  seen" gaps. Delete from there too. The floor tabs on the map count who's
  on each floor; the map stays where you put it.
- Not done: checking it with your real phone moving between floors (needs
  your hardware).

### 6. Remote access and the web dashboard (done)

- Relay (`apps/relay`): a Cloudflare Worker that routes `/bridge/<id>` and
  `/phone/<id>` to one Durable Object per relay id, using WebSocket
  hibernation so an idle relay costs nothing. The first bridge claims a
  relay id with a token (the relay keeps its hash). Each phone's frames are
  wrapped in `{t, c, d}` envelopes over the bridge's single connection. It
  also serves the dashboard at `/app/`. `src/node.ts` is the same rules on
  Node's `ws`, for tests.
- Bridge: **Remote access** on the setup page (paste the relay's address,
  Turn on / Turn off), a client that stays connected with pings and backs off
  when it can't, relayed phones handled like any other connection, and
  `relay` / `role` in `hello`. **Wall screens**: pair a screen (two QR codes,
  at home and anywhere), list and remove screens, and refuse their changes.
  Serves the dashboard at `/app/`, from `apps/mobile/dist-web` or, in the
  add-on, from `app/web`.
- Core and app: pairing links carry the relay; the connection tries home,
  then the relay, and returns home when it can; the status says
  "Live · remote"; the start screen says whether away-from-home access is
  on. History requests made just after connecting wait for the bridge's
  hello.
- Dashboard (`apps/mobile/app/dashboard.tsx`): pairs from the address, then
  shows every floor at once sized to fit, a count per floor, Who's home,
  Today (time per room and the latest moves), the clock, full screen, keeps
  the screen on over https, and dims at night. Side by side on a landscape
  screen, stacked in portrait.
- Free plan budget (Cloudflare's numbers at the time of writing; check the
  dashboard): 100,000 Durable Object requests a day, where 20 incoming
  WebSocket messages count as one, and 13,000 GB-s of Durable Object time a
  day. With nobody away, the bridge's pings are answered without waking the
  Durable Object. Anything connected away from home keeps it awake, at most
  about 10,800 GB-s for a whole day (128 MB × 86,400 s), however many
  screens: there's one Durable Object per relay. Each one away from home
  also adds up to about 22,000 requests a day (5 updates a second while
  people move, far fewer when nobody does). So an all-day remote screen or
  two, plus phones checking in, fit. When a free limit is reached the relay
  stops until the next day; nothing is charged.
- Not done: a real Cloudflare deploy, real iPads and Fire tablets, phones on
  cellular data (needs your account and devices).

### 7. App Store release (done)

- Icon and splash: `apps/mobile/scripts/render-icons.mjs` draws every size
  from SVG (iOS light, dark and tinted; Android adaptive and monochrome;
  splash; web and Play Store images).
- EAS: `eas.json` with development, development-simulator, preview and
  production profiles; `release.json` for the bundle ID and Expo project;
  `pnpm eas` runs a pinned eas-cli with analytics off. Unneeded Android
  permissions are removed.
- Pairing by approval: `pair_hello` → `pair_commit` → `pair_nonce` →
  `pair_reveal`, six-digit code on both sides, **Approve** on the setup
  page, details sealed to the phone (`PROTOCOL.md` §8). Up to three requests
  wait, 3 minutes each.
- Discovery: the bridge-discovery module, a pair screen listing bridges on
  the Wi-Fi with typed address and QR code as fallbacks, and re-finding the
  paired bridge at a new address (`LocalBridgeConnection.foundAt`).
- Privacy: store answers and a privacy policy. Bridge 0.7.0.
- Not done: any native build (needs EAS and your accounts), Bonjour on a
  real network, the store consoles.

### 8. Subscriptions (done)

- Core: `subscription/` (tiers, account ID, plan state, RevenueCat parsing),
  protocol messages `subscription` and `subscription_report`, `shownFrom`
  on history answers, close code 4402.
- Bridge 0.8.0: account secret and plan in `bridge.json`, `Subscriptions`
  (timers for the end of a plan and the deletion date), history kept and
  shown by plan, the setup page's **Plan** card, `relay_url` / `RELAY_URL`,
  waiting for a plan on the shared relay.
- Relay: plan checks with RevenueCat when a bridge connects and every 6
  hours (Durable Object alarm), stored answer reused if RevenueCat is down
  (up to 3 days), 402 / 4402 for unpaid bridges. The Node twin does the
  same with a timer, for tests.
- App: `react-native-purchases`, the Plans screen, a watcher that keeps the
  bridge's plan current, the plan on the start screen, the Activity tab
  following the plan.
- Privacy: store answers for purchases and the user ID, the privacy
  manifest, the policy's Plans section.
- Not done: anything with real stores, RevenueCat, a deployed shared relay or
  a native build.

### 9. Raspberry Pi and room sensors, on Home Assistant (done)

- Room box program: `esphome/homeradar-room.yaml` (LD2450 `xy` at 250 ms,
  radar link and firmware, radar Bluetooth switch, passive Bluetooth proxy,
  Wi-Fi signal, Bluetooth heard per minute) and `esphome/example-room.yaml`.
- Core: `parseXy`, discovery of `_target_N_xy`, `radarHealthEntityIds`,
  and `home/health.ts` (working / offline / radar not answering, and the
  warnings: no area, old firmware, radar Bluetooth on, no Bluetooth heard,
  weak Wi-Fi).
- Bridge 0.9.0: readings per minute and when each radar last saw someone,
  the setup page's **Room sensors** card, the iPhone hint, the pretend Home
  Assistant playing room boxes, and the app packaging for Supervisor
  2026.04+ (base image in the Dockerfile, `io.hass.*` labels, icon and
  logo).
- `pnpm release:pi`: the `homeradar-release` branch, pushed only with
  `--push`.
- README: the guide from a blank memory card to your dot on the map.
- Not done: anything on real hardware; compiling the room program and
  building the app image (blocked or unavailable in this container).

## What I'll ask before each later milestone

- **2 (answered):** bridge on the Mac first, QR in Expo Go, Bermuda states
  to be checked together on the People tab, web dashboard later.
- **3 (answered):** feet and inches, radars on a wall facing in, some rooms
  aren't rectangles, plans drawn from scratch (pictures traced too).
- **4 (answered):** no hardware yet, a medium or large dog, strict naming
  by phone room, and a still person stays where last seen.
- **5 (answered):** keep 30 days, room visits only, household members
  only, and the map stays on your floor with a count on the others.
- **6 (answered):** your own free Cloudflare relay, everything works
  remotely, the dashboard shows all floors, Who's home and Today, on an
  iPad, an Android or Fire tablet, and computers at home and away.
- **7 (answered):** enrolling in Apple's program, EAS cloud builds, both
  stores, bundle ID later, icon A, approve on the setup page.
- **8 (answered):** Plus and Pro, one relay for everyone, a plan covers the
  whole bridge, 24 hours free, no device caps, 7 days' grace.
- **9 (answered):** Home Assistant first, the kit later; an iPhone; a guide
  from a blank memory card to your dot on the map.
- **When your hardware arrives:** whether left and right came out right;
  how many seconds Bermuda takes to change room; after how long an LD2450
  loses you sitting still; whether the dog shows; how often ESPHome sends
  readings.

## Testing in this cloud container

Can test: Vitest unit tests, TypeScript type checks, the Expo app through its
web build in headless Chromium at 390 px (screenshots, including the upload
flow with a generated floor plan image), and the bridge end to end against
the pretend Home Assistant: setup page, pairing, the encrypted stream to the
app's web build, outages and recovery, drawing and placing radars with a
mouse, and two browser "phones" sharing a plan. Since milestone 6, the relay
too, in Cloudflare's own runtime on this machine (`wrangler dev`), with
browsers at tablet and computer sizes as wall screens.

Can't test: the app on an iPhone or the iOS Simulator (no macOS here), Expo
Go, the camera scanner, the Keychain, the native photo picker, file storage
on iOS, touch gestures (drawing with a finger, pinch zoom), the native iOS
build and privacy prompts, the Home Assistant add-on
inside Home Assistant OS, mDNS on a real network, a real Cloudflare deploy
(no account here, and the network doesn't reach Cloudflare), https and
Wake Lock on a real tablet, and anything against your real Home Assistant,
Bermuda or radars. Each milestone's commit message and
summary will list exactly what was and wasn't run.
