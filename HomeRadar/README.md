# HomeRadar

A live floor plan of your house that shows where each person is. It combines
phone presence from [Bermuda BLE](https://github.com/agittins/bermuda) with
mmWave radar targets (HLK-LD2450 on ESPHome) from Home Assistant. It runs
locally: no cloud, no accounts, no analytics.

> **Status: milestone 2 of 5.** The bridge reads your real Home Assistant and
> the app shows each person in the room their phone is in, live, on your own
> floor plan. Radars are listed with their raw readings; putting them on the
> map is milestone 3. See [`docs/PLAN.md`](docs/PLAN.md) for the full plan.

## What's new in milestone 2

- **The bridge talks to Home Assistant.** It logs in with a long-lived token
  (or the Supervisor's, as an add-on), finds your Bermuda area sensors, your
  LD2450 radars and your areas, and follows them live.
- **A setup page on the bridge** (http://localhost:8099 on the computer
  running it): add people by picking their phone's Bermuda sensor, pair
  phones, remove them, and see what the bridge found.
- **QR pairing.** The app scans a code from the setup page. Each phone gets
  its own key, and everything between the phone and the bridge is encrypted.
  The Home Assistant token never leaves the bridge.
- **Live map.** Each person appears in the room that matches their Bermuda
  area, at the room's centre ("phone only"). A status chip says **Live**, or
  what's wrong (bridge offline, Home Assistant offline, token rejected, phone
  removed), and the app reconnects by itself.
- **Rooms ↔ areas.** A room shows people from the Home Assistant area with
  the same name (case, spaces and accents ignored), or from an area you pick
  in the room editor. When drawing rooms, your area names are offered.
- **Raw values** to check your setup: the People tab shows each person's
  Bermuda state, the area it matched and the room it landed in. The Sensors
  tab lists every radar with its live targets in millimetres.
- **A pretend Home Assistant** for trying all this without yours:
  `pnpm --filter @homeradar/bridge fake-ha`.

## Also in the app (from milestone 1)

- **Try demo**: a fictional two-floor sample house with two simulated people
  and a visitor that only the radar sees.
- **My house**: upload a picture of your floor plan, set the scale from one
  wall you know, then drag rectangles to mark rooms. Until you pair the
  bridge, "Juan" walks around it on simulated data.
- **Live map**: dots with initials that move smoothly, fading trails, tinted
  occupied rooms, a dashed grey "?" for radar-only targets, and "phone only"
  dots at the room centre.
- **Who's home**: name, room, source (phone + radar / radar only / phone only)
  and status ("In room for 5 min", or Walking / Still once radars join).
- Floor switcher, pause/resume, legend, and the bottom tabs Map / People /
  Activity / Sensors.
- Dark theme. Respects the system "Reduce motion" setting (no trails, no
  gliding).
- **Web dashboard**: still a placeholder. The phone app comes first; the
  dashboard moves later.

## Repository layout

```
HomeRadar/
├── apps/
│   ├── mobile/      Expo + Expo Router: the main app (iOS, Android, web preview)
│   ├── web/         Next.js dashboard (placeholder for now)
│   └── bridge/      Node service + Home Assistant add-on (addon/)
├── packages/
│   └── core/        Pure TypeScript: geometry, plan editing, simulator,
│                    smoothing, Home Assistant parsing, pairing and encryption,
│                    protocol, connections, entitlements. Vitest tests.
└── docs/
    ├── PLAN.md      Architecture and milestones
    ├── PROTOCOL.md  How the app and bridge pair and talk (encryption included)
    ├── PRIVACY.md   Every piece of data the app handles (for Apple's privacy label)
    └── sample-plan.png  A test floor plan whose rooms match the pretend Home Assistant
```

## Requirements

- Node.js 22 or newer: the LTS version from nodejs.org. Installing it with
  nvm is fine.
- pnpm: `npm install -g pnpm`. It switches itself to the version pinned in
  `package.json`. (`corepack enable` also works, but only on Node 22 to 24:
  newer Node versions no longer include Corepack.) On a Mac where Node came
  from the nodejs.org installer rather than nvm, you may need
  `sudo npm install -g pnpm`.
- To run on a phone: **Expo Go for SDK 58** from the App Store or Play Store.
  Pairing by QR code works in Expo Go. (Finding the bridge automatically with
  Bonjour will need a development build later, because Expo Go can't declare
  its own Bonjour services.)
- A Home Assistant **long-lived access token** for running the bridge on your
  computer (see below). The add-on doesn't need one.

## Setup

```bash
cd HomeRadar
```

```bash
npm install -g pnpm
```

```bash
pnpm install
```

```bash
cp .env.example .env
```

`.env` is git-ignored. Put your Home Assistant token in it (next section).
Set `APP_BUNDLE_ID` before you build for the App Store.

If you made `.env` during milestone 1, add the new settings from
`.env.example`. `BRIDGE_MODE` is no longer used and can go.

The app sends nothing anywhere but your bridge. Some developer tools do send
anonymous usage statistics from your Mac by default (Turborepo, Expo CLI,
Next.js). To turn those off, run these once:

```bash
pnpm turbo telemetry disable
```

```bash
npx next telemetry disable
```

and add `export EXPO_NO_TELEMETRY=1` to your `~/.zshrc`.

## Running

| What | Command |
| --- | --- |
| Mobile app (scan the QR code with Expo Go) | `pnpm mobile` |
| Mobile app in a browser | `pnpm --filter @homeradar/mobile web` |
| Web dashboard stub (http://localhost:3000) | `pnpm web` |
| Bridge on your computer (setup page: http://localhost:8099) | `pnpm bridge` |
| Pretend Home Assistant, to try the bridge without yours | `pnpm --filter @homeradar/bridge fake-ha` |
| All tests | `pnpm test` |
| Type-check everything | `pnpm typecheck` |

Your phone and computer must be on the same Wi-Fi for Expo Go to reach the
dev server.

## Connect your Home Assistant

The bridge runs on your Mac for now. It needs your Mac to be awake and the
terminal open; the Home Assistant add-on (below) will run all the time.

### 1. Make a token

1. In Home Assistant, click your name at the bottom left, then the
   **Security** tab.
2. Under **Long-lived access tokens**, click **Create token** and call it
   `HomeRadar Bridge`.
3. Copy it. Home Assistant shows it only once.
4. In `HomeRadar/.env`, paste it after `HA_TOKEN=`. Check that `HA_URL` is
   the address you open Home Assistant at (`http://homeassistant.local:8123`
   by default; use the Pi's IP address if `.local` doesn't work from your
   Mac).

The token gives full access to your Home Assistant, so keep `.env` private.
To revoke it later, delete it on the same Security page.

### 2. Start the bridge

```bash
pnpm bridge
```

The terminal should say `Home Assistant: connected`. If macOS asks whether
Terminal may find devices on your local network, or whether node may accept
incoming connections, click **Allow**: the first lets the bridge reach Home
Assistant, the second lets your phone reach the bridge.

### 3. Add yourself

Open http://localhost:8099 **on the Mac**. (The setup page only opens on the
computer running the bridge, so no one else on your Wi-Fi can add phones.)

- **Phone sensors found** lists every Bermuda area sensor. Next to
  `sensor.juan_phone_area`, check the name and click **Add person**.
- **Radars found** lists every LD2450 the bridge recognised.

### 4. Pair your phone

1. On the setup page, click **Pair a phone**. A QR code appears. It works for
   15 minutes and only for one phone.
2. In HomeRadar on your phone (`pnpm mobile` and Expo Go, as in the next
   section), tap **Pair with bridge** on the first screen.
3. Allow the camera and point it at the code. Scan it **inside HomeRadar**:
   the iPhone Camera app can't open these codes. You can also copy the link
   under the code and paste it instead.
4. The app opens your house with a green **Live** chip, and the setup page
   says **Paired**.

### 5. Match your rooms to your areas

People appear in the room whose name matches their Bermuda area: a room
called "Living room" matches the area "Living Room". When you draw rooms
with the bridge connected, the app suggests your area names.

For a room with a different name, tap it in the plan editor and pick its
**Home Assistant area**. Someone in an area with no room shows in Who's home
as "Office · not on your plan".

### 6. Check the raw values

- **People** tab: the exact Bermuda state (e.g. `"Kitchen"`), the area it
  matched, the room it landed in, and when it last changed.
- **Sensors** tab: each radar's live targets in millimetres. A radar with no
  one in front of it says "No one detected".

If something looks wrong, these screens show exactly what Home Assistant
sent, so we can work it out from a screenshot.

### Removing a phone

On the setup page, click **Remove** next to it under Paired phones. The phone
stops getting data at once and the app asks to pair again. In the app,
**Forget bridge** on the first screen removes the pairing from the phone.

### Trying it without your Home Assistant

In one terminal:

```bash
pnpm --filter @homeradar/bridge fake-ha
```

In another:

```bash
HA_URL=http://127.0.0.1:8124 HA_TOKEN=fake-token pnpm bridge
```

The pretend Home Assistant has the areas Kitchen, Living Room, Bedroom and
Office, moves Juan between them every 12 seconds, and has a kitchen radar
that sees him while he's in the kitchen. Values typed before `pnpm bridge`
override the ones in `.env`.

To see him on a map, use the sample floor plan in
[`docs/sample-plan.png`](docs/sample-plan.png). Its rooms have the same names
as those areas. To get it onto your iPhone, open the file on your Mac (Finder,
`HomeRadar/docs`), right-click it, choose **Share → AirDrop** and pick your
phone; it saves to Photos. Then in the app:

1. Map → **Main** → **Upload plan for Main** → **Choose from Photos**.
2. **Set the scale**: drag one pin onto the top-left outside corner and the
   other onto the top-right outside corner, type `10` and tap **Set scale**.
3. Drag across each room to draw it and name it **Kitchen**, **Living Room**,
   **Bedroom** or **Office**, then tap **Done, show the map**.

## Try it on your phone

1. On your phone, install **Expo Go** from the App Store or Play Store and
   sign in to a free Expo account.
2. On your computer, sign in to the **same** Expo account. Run `npx expo login`
   in the `HomeRadar` folder; it opens your browser to sign in. Expo Go
   refuses to open the project until both are signed in to the same account.
   You only do this once.
3. Run `pnpm mobile` in the `HomeRadar` folder. A QR code appears in the
   terminal.
4. **iPhone**: scan the QR code with the Camera app. **Android**: scan it from
   inside Expo Go.
5. On iPhone, allow Expo Go to "find and connect to devices on your local
   network" when asked. Without it, the app can't load.

If the phone can't connect (guest Wi-Fi, a VPN, or a router that keeps
devices apart), stop it and run
`pnpm --filter @homeradar/mobile start --tunnel` instead. If Expo Go says the
project uses a different SDK, note which SDK it asks for.

Expo Go shows its own permission messages, not HomeRadar's. HomeRadar's own
texts only appear in a development or App Store build.

### What to check

These are the things that could only be tested on a real phone. Milestone 2
first:

- [ ] **Pair with bridge**: the camera permission prompt appears, the camera
      shows, and the QR code on the setup page is read within a second or two.
- [ ] After pairing, the chip says **Live** and you're in the right room. Walk
      to another room: the dot moves when Bermuda's Area sensor changes.
- [ ] **People** tab: note the exact Bermuda state shown for you, and send it
      along with your Home Assistant area names if anything doesn't match.
- [ ] **Sensors** tab: your radars are listed, and the numbers change when
      you walk in front of one.
- [ ] Stop the bridge (Ctrl+C): the chip turns to **Bridge offline** within a
      few seconds. Start it again: back to **Live** without touching the
      phone.
- [ ] Close Expo Go completely and reopen: still paired.
- [ ] Remove the phone on the setup page: the app says **Not paired**.

From milestone 1:

- [ ] **Try demo**: dots glide, trails fade, **Pause** freezes them, the
      floor switcher shows Upstairs. Scrolling is smooth.
- [ ] **Reduce motion** on (iPhone: Settings → Accessibility → Motion):
      dots jump instead of gliding and there are no trails.
- [ ] **Set up my house → Main → Choose from Photos**: the picker opens and a
      photo or screenshot of your plan (HEIC is fine) loads.
- [ ] **Choose a file**: a PNG or JPEG from Files loads.
- [ ] **Scale**: you can drag both pins with a finger, and tapping moves the
      nearer pin. The page doesn't scroll while you drag.
- [ ] **Rooms**: dragging draws a rectangle, tapping a room selects it, and
      the keyboard doesn't hide the name box.
- [ ] **Map**: your plan shows up dark. If it looks wrong (white, black or
      missing), tap **Plan: original** and note what you saw.
- [ ] Close Expo Go completely, reopen the app, and tap **Open my house**:
      your plan and rooms are still there.
- [ ] The bottom tab labels aren't cut off, and nothing hides behind the
      notch or the home bar.

If something fails, a screenshot and the red error screen's text (if any)
are the most useful things to send back.

## Using your own floor plan

1. On the first screen tap **Set up my house**, then pick a floor (Upper, Main
   or Basement).
2. **Choose from Photos** or **Choose a file**: PNG, JPEG, HEIC or WebP.
   Large images are shrunk to 3000 px on the long side. For a PDF, take a
   screenshot of the page and use that.
3. **Scale**: drag the two pins to the ends of a wall you know, type its
   length (e.g. `4.2` or `4,2 m`), and tap **Set scale**. The app shows the
   floor's total size so you can sanity-check it.
4. **Rooms**: drag a rectangle over each room, give it a name (suggestions
   are offered), and tap **Add room**. Tap a room to rename or delete it.
   Rooms are rectangles for now. For an L-shaped room, use two rectangles.
5. Tap **Done, show the map**.

Tips:
- Rooms whose walls touch (within 30 cm) count as connected. The simulator
  walks people through those gaps, so leave no big holes between rooms.
- If your plan is white with black lines, the map shows it in dark colours.
  If it looks wrong on your phone, tap **Plan: dark** to switch to the
  original colours.
- Everything you upload stays on the phone. See [`docs/PRIVACY.md`](docs/PRIVACY.md).

## Finding your Home Assistant entity names

You'll need these in milestones 2 and 3. Collect them now.

### Phones (Bermuda)

Bermuda creates an **Area** sensor for each device you tell it to track. Its
state is the name of the area the phone is nearest to.

1. In Home Assistant go to **Settings → Devices & services → Bermuda BLE
   Trilateration**. Open the device for your phone. The **Area** sensor is
   listed under Sensors. Click it, then the cog, to see its entity id.
2. Or go to **Developer tools → States** and type `_area` in the filter box.

You're looking for something like `sensor.juan_phone_area`. You don't type
it anywhere: the bridge's setup page lists every Bermuda area sensor it
finds, and you add a person next to theirs. (Before pairing, the simulated
house still uses that name for Juan, from `apps/mobile/src/household.ts`.)

The bridge also accepts what the sensor reports in several forms: an area
name ("Living Room"), an area id ("living_room"), or Bermuda's area
attributes. "unknown", "unavailable" and "not_home" mean "not in any room".
Check the People tab to see which form yours uses.

iPhones change their Bluetooth address every few minutes, so Bermuda can only
follow them through Home Assistant's **Private BLE Device** integration (it
uses the phone's IRK). If your Area sensor keeps going to "unknown", check
Bermuda's documentation on iOS devices.

### Radars (ESPHome + HLK-LD2450)

Each target's position comes from two sensors, X and Y, in millimetres
relative to the radar. They exist only if your ESPHome YAML declares them
under the `ld2450` sensor platform (`target_1:` with `x:` and `y:`, and the
same for targets 2 and 3).

1. Go to **Settings → Devices & services → ESPHome**, open the device (e.g.
   "kitchen-radar") and look for **Target 1 X**, **Target 1 Y**, and so on.
2. Or in **Developer tools → States** filter by `target_1_x`.

Entity ids look like `sensor.kitchen_radar_target_1_x`. HomeRadar only needs
the part before `_target`: `sensor.kitchen_radar`. A target that reads `0`
for both X and Y means "no target". The bridge finds radars by this naming
on its own, and names each one after its ESPHome device. Give the device an
area in Home Assistant and the Sensors tab shows it.

### List them all at once

Paste this into **Developer tools → Template**:

```jinja
Phones:
{{ states.sensor | selectattr('entity_id', 'search', '_area$') | map(attribute='entity_id') | list }}
Radars:
{{ states.sensor | selectattr('entity_id', 'search', '_target_1_x$') | map(attribute='entity_id') | map('replace', '_target_1_x', '') | list }}
```

Your areas (to link rooms to) are under **Settings → Areas, labels & zones**.

## The bridge and add-on

The bridge is the only part that holds Home Assistant access. The app never
gets a token; it only gets what the bridge sends it.

- **On your computer** (`pnpm bridge`): the setup page is
  http://localhost:8099, and http://localhost:8099/health returns JSON. Phones
  connect to `ws://<your Mac's address>:8099/ws`. The bridge keeps its people
  and paired phones in `apps/bridge/data/bridge.json` (git-ignored, readable
  only by you).
- **As an add-on** (not tested yet, see below): build the bundle with
  `pnpm --filter @homeradar/bridge build`, which writes
  `apps/bridge/addon/app/index.mjs`. Then copy the `apps/bridge/addon` folder
  into the `addons` share on your Pi (via the Samba or SSH add-on) as
  `addons/homeradar_bridge`. In Home Assistant go to **Settings → Add-ons →
  Add-on store → ⋮ → Check for updates**, then install **HomeRadar Bridge**
  from "Local add-ons". It uses the Supervisor's access, so no token is
  needed, and its setup page is the **HomeRadar** panel in the sidebar. See
  [`apps/bridge/addon/DOCS.md`](apps/bridge/addon/DOCS.md).

Security, in short:
- Phones must be paired. A pairing code holds a key made for one phone, works
  for 15 minutes, and can be revoked on the setup page.
- The bridge and phone prove to each other that they hold the key, then
  encrypt every message (XChaCha20-Poly1305). Someone else on your Wi-Fi
  can't read positions or pretend to be your bridge.
- The setup page only opens on the computer running the bridge (or through
  Home Assistant's sidebar for the add-on).
- Don't forward port 8099 on your router. Remote access is a later feature.

The bridge also announces itself on your network with Bonjour
(`_homeradar._tcp`). The app doesn't use that yet; pairing codes carry the
bridge's address instead (its IP and its `.local` name, tried in turn).

## What is simulated

- **Try demo** is entirely simulated, as before.
- **My house before pairing**: your plan is real, Juan walking around it is
  not.
- **My house once paired**: people's rooms are real, from Bermuda. Each
  person is drawn at the centre of their room because Bermuda only knows the
  room, not where in it. Radar targets are shown raw on the Sensors tab but
  not on the map yet (milestone 3 places them), so there are no "unknown
  person" dots from real radars yet.

## What was tested, and what wasn't

Tested here (Linux, headless Chromium at phone size, 390 × 844):
- 121 automated tests, 103 for the core and 18 for the bridge
  (`pnpm test`): the encryption and handshake, Home Assistant parsing, the
  bridge talking to a pretend Home Assistant over a real WebSocket, pairing,
  removal, and wrong keys being refused.
- Type checks for all four packages (`pnpm typecheck`).
- End to end with the pretend Home Assistant: setup page → add Juan → pair
  a phone → paste the link in the app (web build) → **Live** → People and
  Sensors tabs show the raw values → upload a plan, link a room to an area →
  Juan moves through Kitchen, Lounge (linked to Living Room), Bedroom and
  "Office · not on your plan" → remove the phone → **Not paired**.
- Outages: Home Assistant stopped and restarted, the bridge stopped and
  restarted: the app shows the right chip and goes back to **Live** by itself.
  The pairing survives a reload.
- The iOS and Android JavaScript bundles build (`expo export`), and every
  native library matches the versions Expo SDK 58 expects.
- The app's native settings (camera permission text, no microphone, local
  network access, Android plain-WebSocket permission, pairing key kept out of
  backups) come out as intended in `expo config`.

**Not tested** (no Mac, phone or Home Assistant here):
- Your real Home Assistant, Bermuda sensors and radars. The parsing follows
  Home Assistant's WebSocket API and ESPHome's LD2450 entity names, but the
  exact values your Bermuda sensor reports are unknown until you check the
  People tab.
- Scanning the QR code with the camera (the test pasted the link instead),
  and the camera permission prompt.
- The app on a real phone or in Expo Go at all for milestone 2, including the
  encryption running on the phone's JavaScript engine (Hermes) and storing
  the pairing in the iOS Keychain.
- The phone reaching the bridge over your Wi-Fi, macOS firewall prompts, and
  the `.local` fallback address.
- Bonjour announcements on a real network.
- Building or running the Home Assistant add-on (Docker image, Supervisor
  token, ingress panel, host network). The Docker build couldn't download its
  base image here.
- From milestone 1: the native photo and file pickers, saving plans to phone
  storage, the dark-plan colour filter on iOS and Android, and a native App
  Store build.

## Shipping to the App Store (later)

- Set `APP_BUNDLE_ID` in `.env` to an identifier you own.
- Add a real app icon and splash image (not included yet).
- Build with EAS (`eas build -p ios`) or on a Mac with Xcode.
- Apple reviewers won't have your Home Assistant, so point them to
  **Try demo** in the review notes.
- Privacy label: see [`docs/PRIVACY.md`](docs/PRIVACY.md). Today it's "Data
  Not Collected".

## Troubleshooting

- **Expo Go says the project needs a newer or older SDK**: install the Expo Go
  version for SDK 58, or use `pnpm --filter @homeradar/mobile web` in a
  browser.
- **The phone can't reach the dev server**: make sure both are on the same
  Wi-Fi, or try `pnpm --filter @homeradar/mobile start --tunnel` (Expo may
  ask to install its tunnel helper the first time).
- **"Rooms" step is greyed out**: set the scale first.
- **"That's smaller than 0.5 m on a side"**: rooms must be at least 0.5 m
  on each side. If normal-sized rooms are refused, the scale is probably
  wrong. Set it again from a longer wall.

Bridge and pairing:
- **Bridge offline** in the app: is `pnpm bridge` still running and the Mac
  awake? Is the phone on the same Wi-Fi (not guest Wi-Fi)? If macOS asked
  about incoming connections for node and you clicked Deny, allow it in
  System Settings → Network → Firewall → Options. If your Mac's IP address
  changed, the app also tries its `.local` name; if that fails too, pair
  again, or set `BRIDGE_PUBLIC_HOST` in `.env` to a fixed address.
- **Home Assistant not set up**: `HA_URL` or `HA_TOKEN` is missing in `.env`.
  Restart the bridge after editing `.env`.
- **Token rejected**: make a new long-lived token and put it in `.env`.
- **Home Assistant offline**: the bridge can't reach `HA_URL`. Open that
  address in the Mac's browser. If macOS asked whether Terminal may find
  devices on your local network and you said no, allow it in System Settings
  → Privacy & Security → Local Network.
- **Not paired**: the phone was removed on the setup page, or the bridge's
  data was reset. Pair again.
- **"That isn't a HomeRadar pairing code"**: scan the code on the bridge's
  setup page, not Expo's. The link starts with `homeradar://pair`.
- **"This code has expired"** on the setup page: codes last 15 minutes. Click
  **Pair a phone** again.
- **Someone shows "… · not on your plan"**: their Bermuda area has no room
  with that name. Rename the room, or link it to the area in the plan editor.
- **"Phone sensor not found"**: the person's Bermuda entity doesn't exist
  any more (renamed or removed). Remove the person on the setup page and add
  them again from the list.
- **"Phone not seen"**: Bermuda reports `unknown` or `unavailable`. On
  iPhones this usually means the Private BLE Device setup is missing (see
  "Phones (Bermuda)" above).
