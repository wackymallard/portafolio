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
    PROTOCOL.md           WebSocket API (milestone 2)
  packages/core/          pure TypeScript, no React, no Node-only APIs
    src/geometry/         points, polygons, centroids, point-in-polygon
    src/plan/             Floor, Room, RadarSensor, Person types + fixtures
    src/motion/           render interpolation, trails, Walking/Still status
    src/simulator/        seeded, deterministic house simulator
    src/protocol/         bridge <-> client message types, versioned
    src/connection/       HomeConnection interface + DemoConnection
    src/entitlements/     free / Plus / Family feature flags
    src/theme/            design tokens shared by every app
    src/transform/        sensor -> plan coordinates      (milestone 3)
    src/fusion/           Bermuda + radar fusion          (milestone 4)
    src/smoothing/        deadband + EMA / Kalman         (milestone 4)
    src/ha/               Home Assistant entity types     (milestone 2)
  apps/mobile/            Expo SDK 58, Expo Router, TypeScript (main product)
  apps/web/               Next.js 16 dashboard (stub in milestone 1)
  apps/bridge/            Node 22 service + Home Assistant add-on files
```

## Core data model

All geometry is in **millimetres**, per floor, origin at the top-left of the
plan, x to the right and y down (the same as the screen). The renderers scale
with an SVG `viewBox`, so the stored numbers stay real-world and the radar's
mm readings need no unit conversion.

```ts
Floor        { id, name, level, widthMm, heightMm, image?, rooms, sensors }
FloorImage   { uri, widthPx, heightPx, mmPerPx }          // scale set by calibration
Room         { id, name, haAreaId?, polygon: Point[] }   // a rectangle is 4 points
RadarSensor  { id, roomId, entityPrefix, pose: { x, y, rotationDeg },
               flipX, rangeMm, fovDeg }                   // e.g. "sensor.kitchen_radar"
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
  readonly status: "idle" | "connecting" | "live" | "paused" | "error";
  connect(): Promise<void>;
  disconnect(): void;
  subscribe(listener: (event: ConfigEvent | SnapshotEvent | StatusEvent) => void): () => void;
}
```

- `DemoConnection` (milestone 1): runs the simulator in the app, no network.
- `LocalBridgeConnection` (milestone 2): WebSocket to the bridge on the LAN.
- `RelayConnection` (paid tier, later): the same protocol through a relay.
  Only this class changes, the UI does not.

## Bridge, pairing and discovery (milestone 2)

- **Home Assistant access.** As an add-on with `homeassistant_api: true` the
  bridge gets a Supervisor token, so **you don't need to make a long-lived
  token** in production. For local development outside Home Assistant,
  `HA_URL` and `HA_TOKEN` come from `.env`.
- **Live data.** Home Assistant WebSocket API, `subscribe_entities`, filtered to
  the Bermuda area sensors and the radar target sensors.
- **History.** SQLite (`better-sqlite3`) in the add-on's `/data` folder.
- **Pairing.** The bridge's web UI (a Home Assistant sidebar panel through
  Ingress) shows a QR code:
  `homeradar://pair?v=1&host=<ip>&port=<port>&bridge=<id>&key=<device key>`.
  Each scan creates a new per-device key that you can revoke in the same UI.
- **Auth and transport.** The device proves it has the key with an HMAC
  challenge, so the key never crosses the network. Messages are encrypted
  with XChaCha20-Poly1305 (`@noble/ciphers`, pure JS, runs in React Native).
  React Native cannot easily pin a self-signed TLS certificate, which is why
  the encryption lives in the app layer rather than in TLS.
- **Discovery.** mDNS service `_homeradar._tcp`. The add-on needs
  `host_network: true` for multicast. Bonjour browsing in the app needs a
  native module, so testing discovery needs an **Expo development build**, not
  Expo Go. Scanning the QR code works without discovery.
- **iOS config.** `NSLocalNetworkUsageDescription`,
  `NSBonjourServices: ["_homeradar._tcp"]`, `NSAllowsLocalNetworking`, and
  `NSCameraUsageDescription` (added in milestone 2 with the scanner).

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

### 1. Setup, simulator, uploaded floor plan, live map (this one)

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

### 2. Real Home Assistant connection through the bridge

Home Assistant WebSocket client, entity discovery, pairing QR, device keys,
encryption, mDNS, `LocalBridgeConnection`, QR scanner in the app, web
dashboard catches up with the mobile map, add-on build for `aarch64`.

### 3. Floor plan editor, sensor placement, coordinate transform

Builds on the milestone 1 upload: polygon rooms, drawing rooms with no image,
linking rooms to Home Assistant areas, sending the plan to the bridge so every
device shares it, placing radars with position and rotation, and a live
preview of the radar cone and raw targets so you can check the placement.

### 4. Fusion, smoothing, unknown-person handling

The algorithm above, with tests. The simulator gains a "raw sensor" mode
(noisy LD2450 readings in sensor coordinates plus Bermuda states), so demo
mode runs through the real fusion pipeline.

### 5. Activity history and multiple floors

SQLite history on the bridge, Activity tab (timeline per person, room
visits), all three floors, stairs handled as a floor change when Bermuda
moves a phone to a room on another floor.

## What I'll ask before each later milestone

- **2:** your Home Assistant version; whether the Bermuda area sensor state
  shows the Home Assistant area name (Developer tools → States); the radar
  entity names for one room; whether you test with Expo Go or a development
  build; whether you have a Mac with Xcode or will use EAS Build.
- **3:** how each radar is mounted
  (height, which way it faces, upside down or not); one radar per room, or
  more in some rooms.
- **4:** rooms where two radars overlap; how jumpy the raw readings look.
- **5:** how long to keep history; which rooms have stairs.

## Testing in this cloud container

Can test: Vitest unit tests, TypeScript type checks, the Expo app through its
web build in headless Chromium at 390 px (screenshots, including the upload
flow with a generated floor plan image), the Next.js build, and the bridge's
`/health` and WebSocket stream.

Can't test: the app on an iPhone or the iOS Simulator (no macOS here), Expo
Go, the native photo picker, file storage on iOS, the native iOS build and
privacy prompts, the Home Assistant add-on
inside Home Assistant OS, mDNS on a real network, and anything against your
real Home Assistant, Bermuda or radars. Each milestone's commit message and
summary will list exactly what was and wasn't run.
