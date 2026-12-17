# HomeRadar

A live floor plan of your house that shows where each person is. It combines
phone presence from [Bermuda BLE](https://github.com/agittins/bermuda) with
mmWave radar targets (HLK-LD2450 on ESPHome) from Home Assistant. It runs
locally: no cloud, no accounts, no analytics.

> **Status: milestone 1 of 5.** The app runs on simulated people. You can
> upload your own floor plan, set its scale and mark rooms, and watch a
> simulated household move around it. The real Home Assistant connection is
> milestone 2. See [`docs/PLAN.md`](docs/PLAN.md) for the full plan.

## What's in milestone 1

- **Try demo**: a fictional two-floor sample house with two simulated people
  and a visitor that only the radar sees.
- **My house**: upload a picture of your floor plan, set the scale from one
  wall you know, then drag rectangles to mark rooms. The map then uses your
  plan, with "Juan" walking around on simulated data.
- **Live map**: dots with initials that move smoothly, fading trails, tinted
  occupied rooms, a dashed grey "?" for radar-only targets, and "phone only"
  dots at the room centre.
- **Who's home**: name, room, source (phone + radar / radar only / phone only)
  and status (Walking / Still for X min).
- Floor switcher, pause/resume, legend, and the bottom tabs Map / People /
  Activity / Sensors.
- Dark theme. Respects the system "Reduce motion" setting (no trails, no
  gliding).
- **Bridge**: a Node service, packaged as a Home Assistant add-on, that serves
  the demo over WebSocket on your network. It's a skeleton for milestone 2.
- **Web dashboard**: a stub that proves the shared code builds in Next.js.

## Repository layout

```
HomeRadar/
├── apps/
│   ├── mobile/      Expo + Expo Router: the main app (iOS, Android, web preview)
│   ├── web/         Next.js dashboard (stub in milestone 1)
│   └── bridge/      Node service + Home Assistant add-on (addon/)
├── packages/
│   └── core/        Pure TypeScript: geometry, plan editing, simulator,
│                    smoothing, protocol, connections, entitlements. Vitest tests.
└── docs/
    ├── PLAN.md      Architecture and milestones
    └── PRIVACY.md   Every piece of data the app handles (for Apple's privacy label)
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
  Milestone 2 (Bonjour discovery) needs a development build instead, because
  Expo Go can't declare its own Bonjour services.
- For the add-on: Home Assistant OS (or Supervised) on your Raspberry Pi 5.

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

`.env` is git-ignored. Milestone 1 runs fine with the example values. Set
`APP_BUNDLE_ID` before you build for the App Store.

## Running

| What | Command |
| --- | --- |
| Mobile app (scan the QR code with Expo Go) | `pnpm mobile` |
| Mobile app in a browser | `pnpm --filter @homeradar/mobile web` |
| Web dashboard stub (http://localhost:3000) | `pnpm web` |
| Bridge on your computer (http://localhost:8099) | `pnpm bridge` |
| All tests | `pnpm test` |
| Type-check everything | `pnpm typecheck` |

Your phone and computer must be on the same Wi-Fi for Expo Go to reach the
dev server.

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

These are the things that could only be tested on a real phone:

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

You're looking for something like `sensor.juan_phone_area`. The app currently
assumes exactly that name for Juan. You can change it in
`apps/mobile/src/household.ts`.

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
for both X and Y means "no target".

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

The bridge is the only part that will ever hold Home Assistant access. The
app never gets a token.

- **On your computer** (`pnpm bridge`): open http://localhost:8099 for a
  status page and http://localhost:8099/health for JSON. Clients connect to
  `ws://<host>:8099/ws`.
- **As an add-on** (not tested yet, see below): build the bundle with
  `pnpm --filter @homeradar/bridge build`, which writes
  `apps/bridge/addon/app/index.mjs`. Then copy the `apps/bridge/addon` folder
  into the `addons` share on your Pi (via the Samba or SSH add-on) as
  `addons/homeradar_bridge`. In Home Assistant go to **Settings → Add-ons →
  Add-on store → ⋮ → Check for updates**, then install **HomeRadar Bridge**
  from "Local add-ons". Inside Home Assistant the add-on uses the
  Supervisor's token, so you don't create a long-lived token.

In milestone 1 the bridge only streams the fictional demo house. It has no
pairing or authentication yet, so don't expose port 8099 to the internet.
Milestone 2 adds QR pairing with a per-device key and encryption.

## What is simulated

Everything you see moving is simulated in milestone 1. The simulator picks
random rooms, walks people through doorways, lets them sit still, and
sometimes drops the radar to show "phone only". The demo also has a visitor
who appears on radar only. Your uploaded plan is real. The people on it are
not, yet.

## What was tested, and what wasn't

Tested here (Linux, headless Chromium at phone size, 390 × 844):
- 55 unit tests for the core logic and 2 for the bridge (`pnpm test`).
- Type checks for all four packages (`pnpm typecheck`).
- The app as a web build: demo, floor switching, pause, the visitor, phone
  only, all tabs, reduced motion, and the full upload → scale → rooms → map
  flow with a test plan image. The plan survives a reload.
- The iOS and Android JavaScript bundles build (`expo export`), and every
  native library matches the versions Expo SDK 58 expects.
- `next build` of the web stub.
- The bridge: health, status page, and a WebSocket client receiving live
  snapshots from the bundled build.

**Not tested** (no Mac, phone or Home Assistant here):
- Anything on a real iPhone or Android phone, in Expo Go, or in the iOS
  Simulator.
- The native photo and file pickers, saving plans to phone storage, and the
  permission prompts.
- The dark-plan colour filter on iOS and Android (hence the **Plan: dark /
  original** fallback button).
- Building or running the Home Assistant add-on (Docker image, Supervisor
  token, ingress, host network).
- mDNS / Bonjour discovery, and anything with your real Home Assistant,
  Bermuda or radars.
- Native App Store build (EAS or Xcode).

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
