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
| M2: pairing | QR code scanned in Expo Go (or the link pasted). The bridge announces itself with Bonjour, but browsing for it in the app waits for a development build. |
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
  apps/mobile/            Expo SDK 58, Expo Router, TypeScript (main product)
  apps/web/               Next.js 16 dashboard (placeholder for now)
  apps/bridge/            Node 22 service + Home Assistant add-on files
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
               motion: { state: "walking" | "still", since } }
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

1. **Transform.** For a sensor at `s` facing `θ` (degrees, 0 = towards +x,
   clockwise because y points down): forward `f = (cos θ, sin θ)`, right
   `r = (−sin θ, cos θ)`. A target at radar `(x, y)` lands at
   `s + y·f + x·r`; `flipX` mirrors x for sensors mounted the other way up.
   A reading of `(0, 0)` means "no target" on the LD2450 and is dropped.
2. **Bucket by room.** Each target goes to the room whose polygon contains it.
   Targets from two radars within 300 mm of each other are merged.
3. **Match people.** People whose Bermuda area is that room are candidates.
   One person: the target nearest their previous position. Several people:
   the assignment with the smallest total distance to previous positions
   (at most 3 × 3 per room, so brute force is fine).
4. **Leftovers.** Unmatched targets become "Unknown person, radar only"
   tracks, with stable ids from frame-to-frame nearest-neighbour matching.
   Unmatched people become "phone only" at the room centroid. This also
   covers someone sitting still, because the LD2450 tends to lose motionless
   targets.
5. **Smooth.** Ignore moves under 150 mm, then an exponential moving average
   whose weight depends on the time step. If that still looks jumpy, swap in
   a constant-velocity Kalman filter behind the same interface.
6. **Status.** Walking while speed stays above about 0.3 m/s; otherwise
   "Still for X min", counted from when the person stopped.

All of this is pure functions in `packages/core` with Vitest tests built from
recorded and simulated frames.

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
- `RelayConnection` (paid tier, later): the same protocol through a relay.
  Only this class changes, the UI does not.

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
- **Pairing.** The setup page ("Pair a phone") makes a new phone id and a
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
- **History** (milestone 5): SQLite in the add-on's `/data` folder.
- **iOS and Android config.** `NSLocalNetworkUsageDescription`,
  `NSBonjourServices: ["_homeradar._tcp"]`, `NSAllowsLocalNetworking`,
  `NSCameraUsageDescription`; microphone removed; Android
  `usesCleartextTraffic` for the local `ws://` connection.

## Subscriptions (later)

`packages/core/src/entitlements` maps tiers to features, and the UI only ever
asks `can(feature)`. Milestone 1 ships the layer with a "free" stub source.
RevenueCat (`react-native-purchases`) replaces the stub later. Draft tiers
(your call):

| Feature | Free | Plus | Family |
| --- | --- | --- | --- |
| Live map, all floors | yes | yes | yes |
| Activity history | 24 h | 30 days | 90 days |
| Remote access through the relay | no | yes | yes |
| Paired devices | 2 | 5 | 10 |

## Privacy

`docs/PRIVACY.md` lists every piece of data, where it lives, and whether it
leaves the house. By default nothing leaves the local network. Apple's label
counts data the developer or third parties can access; data that only travels
between your phone and your own bridge is not "collected". That changes when
RevenueCat (purchase history, an app user id) or the relay arrives, and the
file will say so at that point.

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
  prove the workspace wiring.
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

### 4. Fusion, smoothing, unknown-person handling

The algorithm above, with tests. The simulator gains a "raw sensor" mode
(noisy LD2450 readings in sensor coordinates plus Bermuda states), so demo
mode runs through the real fusion pipeline.

### 5. Activity history and multiple floors

SQLite history on the bridge, Activity tab (timeline per person, room
visits), all three floors, stairs handled as a floor change when Bermuda
moves a phone to a room on another floor.

## What I'll ask before each later milestone

- **2 (answered):** bridge on the Mac first, QR in Expo Go, Bermuda states
  to be checked together on the People tab, web dashboard later.
- **3 (answered):** feet and inches, radars on a wall facing in, some rooms
  aren't rectangles, plans drawn from scratch (pictures traced too).
- **4:** whether left and right came out right on your radars; rooms where
  two radars overlap; how jumpy the raw readings look; what the People tab
  shows for your Bermuda state and whether every room matched.
- **5:** how long to keep history; which rooms have stairs.

## Testing in this cloud container

Can test: Vitest unit tests, TypeScript type checks, the Expo app through its
web build in headless Chromium at 390 px (screenshots, including the upload
flow with a generated floor plan image), the Next.js build, and the bridge
end to end against the pretend Home Assistant: setup page, pairing, the
encrypted stream to the app's web build, outages and recovery, drawing and
placing radars with a mouse, and two browser "phones" sharing a plan.

Can't test: the app on an iPhone or the iOS Simulator (no macOS here), Expo
Go, the camera scanner, the Keychain, the native photo picker, file storage
on iOS, touch gestures (drawing with a finger, pinch zoom), the native iOS
build and privacy prompts, the Home Assistant add-on
inside Home Assistant OS, mDNS on a real network, and anything against your
real Home Assistant, Bermuda or radars. Each milestone's commit message and
summary will list exactly what was and wasn't run.
