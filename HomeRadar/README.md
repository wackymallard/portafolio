# HomeRadar

A live floor plan of your house that shows where each person is. It combines
phone presence from [Bermuda BLE](https://github.com/agittins/bermuda) with
mmWave radar targets (HLK-LD2450 on ESPHome) from Home Assistant. It runs
locally: no accounts, no analytics. Free shows the live map at home and the
last 24 hours of activity; Plus and Pro (subscriptions) keep 30 or 90 days
and add the map away from home, through a relay that passes along messages it
can't read.

> **Status: milestone 9.** Built: a live map of every floor, one dot per
> person from Bermuda and the radars, "?" dots for anyone without a phone,
> an Activity tab, remote access, a wall-screen dashboard, what the App Store
> and Google Play need, Plus and Pro through RevenueCat, and now **the room
> box program and the Home Assistant app for your Raspberry Pi**, with a
> [step-by-step guide](#from-a-blank-memory-card-to-your-dot-on-the-map)
> from a blank memory card to your dot on the map. What's left is checking
> it with your real Pi, radars, iPhone, store accounts and RevenueCat. See
> [`docs/PLAN.md`](docs/PLAN.md) for the full plan.

## What's new in milestone 9

- **A step-by-step guide**,
  [From a blank memory card to your dot on the map](#from-a-blank-memory-card-to-your-dot-on-the-map):
  what to buy and why, Home Assistant OS on the Pi, one room box at a time,
  your iPhone's Bluetooth key, Bermuda, HomeRadar and the app. Each step
  says what you should see, and what to do if you don't.
- **The room box program** ([`esphome/homeradar-room.yaml`](esphome/homeradar-room.yaml)),
  for an ESP32 board with an HLK-LD2450. Each room's own file is a few
  lines ([`esphome/example-room.yaml`](esphome/example-room.yaml)) that pull
  it in, so a fix reaches every box the next time you install. It sends each
  person's position as one `x,y` reading about 4 times a second (ESPHome's
  new `xy` sensors, so x and y always come from the same moment), passes
  phone Bluetooth to Bermuda (listen-only), and reports the box's health:
  radar link, radar firmware, Wi-Fi signal and how much Bluetooth it hears.
- **Room sensors on the setup page** (replacing "Radars found"): each box
  with its readings per second, Wi-Fi, Bluetooth and when it last saw
  someone, and plain fixes for what's wrong: offline since when, the radar
  not answering (the wires), no area, old radar firmware, the radar's own
  Bluetooth left on, no Bluetooth heard, weak Wi-Fi. The pretend Home
  Assistant now plays room boxes, including a few set up wrong on purpose.
- **The HomeRadar app installs on today's Home Assistant.** Home Assistant
  now calls add-ons "apps" and, since Supervisor 2026.04, no longer reads
  `build.yaml`; the app names its own base image now. You install it from
  this repository's `homeradar-release` branch (step 11 of the guide), which
  `pnpm release:pi` builds and pushes only when you say so.
- Radars with your own ESPHome YAML (separate X and Y sensors) still work.
  If a radar has both, HomeRadar uses the `xy` ones.
- The bridge is now 0.9.0. Its privacy list has four new rows (the box's
  health readings, kept in memory only):
  [`docs/PRIVACY.md`](docs/PRIVACY.md).

## From milestone 8

- **Plans: Free, Plus and Pro** (your answers). Free: the live map at home
  and the last 24 hours of activity. **Plus**: 30 days of activity and the
  map away from home. **Pro**: 90 days and the map away from home. No limits
  on phones or screens. Prices, lengths and free trials are whatever you set
  in App Store Connect and the Play Console; the app shows the store's own.
- **A plan belongs to the bridge, not to a person** (your answer: everyone on
  that bridge). The bridge makes a random account ID for itself
  (`hr_…`, shown on its setup page under **Plan**); purchases are filed under
  it at RevenueCat. Whoever buys, every phone and screen paired with that
  bridge gets it. There's nothing to sign up for.
- **Plans screen** in the app: **Plans** on the start screen (next to the
  bridge). It shows the current plan, Plus and Pro with the store's prices,
  **Subscribe**, **Restore purchases**, **Manage subscription**, the
  auto-renewal terms and links to the privacy policy and terms of use. After
  a purchase the phone tells the bridge straight away.
- **When a plan ends, the bridge waits 7 days** (your answer). The app goes
  back to the last 24 hours at once, and the older history stays on the
  bridge for 7 more days in case you renew; then it's trimmed to 24 hours.
  If a renewal was due but no phone or relay has confirmed it yet, the
  bridge waits up to 30 days instead, so a phone that's been away doesn't
  cost you your history. A refund (or moving the plan to another bridge)
  gets the same 7 days.
- **The shared relay** (your answer: you run one for everyone). Remote
  access now normally goes through your HomeRadar relay on your Cloudflare
  account, which checks each bridge's plan with RevenueCat (your secret key
  stays a Cloudflare secret). A bridge without Plus or Pro is turned away
  with a clear message on the setup page, and the relay disconnects it when
  a plan ends. Anyone can still run their own relay, which checks nothing.
- **The Activity tab follows the plan**: back as far as the plan allows, a
  note on Free and when a plan has ended, with **See plans**.
- **The privacy label changes** (purchase history, as you said): App Store
  **Purchases → Purchase History** and **Identifiers → User ID**; Google
  Play **Financial info → Purchase history** and **Personal info → User
  IDs**. Everything else is still not collected. Step by step in
  [`docs/PRIVACY.md`](docs/PRIVACY.md#filling-in-the-store-forms-milestone-8);
  the privacy policy has a new **Plans** section.
- The bridge is now 0.8.0 (update the add-on). The add-on's `history_days`
  is now only a limit and empty by default; if you had set it, clear it so
  Pro can keep 90 days.
- Setting up RevenueCat and the stores:
  [Subscriptions (Plus and Pro)](#subscriptions-plus-and-pro).

## From milestone 7

- **A real icon and splash screen**: the house with radar rings you picked
  (design A). iOS gets light, dark and tinted versions, Android an adaptive
  icon with a themed (monochrome) layer, and both a splash screen in the
  app's dark colour. The dashboard gets icons for **Add to Home Screen**,
  and the Play Store its 512 px icon and 1024 × 500 feature graphic.
  `pnpm --filter @homeradar/mobile icons` redraws them all from
  `apps/mobile/scripts/render-icons.mjs`.
- **Builds that don't need Expo Go**, made on Expo's build servers (EAS,
  your answer) for the App Store and Google Play (your answers).
  `apps/mobile/eas.json` has a development build (HomeRadar with Expo's
  developer menu), one for the iOS Simulator on your Mac, a preview build to
  share, and the store build. See
  [Building for the App Store and Google Play](#building-for-the-app-store-and-google-play).
- **The app finds the bridge by itself.** In those builds, **Pair with
  bridge** lists the bridges on your Wi-Fi. Tap yours and the phone shows a
  six-digit code; the setup page shows a request with the same code and
  **Approve** / **Decline** (your answer). No camera, no link to copy. The
  QR code still works (**Use a QR code instead**), and so does typing the
  bridge's address, which is how Expo Go and the web build pair.
- **Nobody else on the Wi-Fi can slip in.** It works like pairing a
  Bluetooth device: both sides pick secret numbers before seeing each
  other's, so a device in the middle can't make the two codes match, and
  nothing is sent until you approve. Requests through the relay are refused,
  at most three wait at once, and each expires after 3 minutes. The setup
  page now also shows the bridge's address.
- **It follows the bridge to a new address.** If your router gives the
  bridge a new IP address, the app finds it on the Wi-Fi and saves it,
  without pairing again (in those builds).
- **Privacy answers for both stores.** [`docs/PRIVACY.md`](docs/PRIVACY.md#filling-in-the-store-forms-milestone-8)
  has what to tick in App Store Connect's **App Privacy** and Google Play's
  **Data safety**: "Data Not Collected" and "No data collected" until
  milestone 8 added plans.
  [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md) is the privacy policy
  both stores ask for.
- The bridge is now 0.7.0 (update the add-on). An older bridge still pairs
  with the QR code, and the app says so.

## From milestone 6

- **Away from home.** Turn on **Remote access** on the bridge's setup page
  and the app keeps working on mobile data or someone else's Wi-Fi: the map,
  Who's home, Activity and plan editing, everything (your answer). The status
  chip says **Live · remote**. At home it goes straight to the bridge as
  before, and switches back by itself when you get home.
- **A relay that can't read your data.** Phones and the bridge already
  encrypt every message with a key only they have. The relay just passes
  those encrypted messages between them. It runs on your own free Cloudflare
  account (your answer), you deploy it from your Mac with one command, and
  it's off until you turn it on. Your bridge connects out to it, so there's
  nothing to change on your router. What the relay can still see (addresses,
  times, sizes) is in [`docs/PRIVACY.md`](docs/PRIVACY.md#what-the-relay-can-see).
- **Wall-screen dashboard.** A browser page for an iPad on the wall, an
  Android or Fire tablet, or a computer, at home or away (your answers). It
  shows every floor at once, sized to fit, with how many people are on each,
  **Who's home**, and **Today**: time in each room and the latest moves
  (your answers). It's the app's own map, so it looks the same. A big clock,
  a full-screen button, it keeps the screen on (over the https address), and
  it dims from 11 PM to 6 AM (tap to brighten).
- **Screens can only look.** Pair one from **Wall screens → Pair a screen**
  on the setup page: you get a QR code for at home and one for anywhere.
  A screen has its own key like a phone, can be removed on its own, and
  can't change the plan or delete history. The phone app refuses a screen's
  code, so they don't get mixed up.
- **`apps/web` is gone.** The Next.js placeholder was replaced by the
  dashboard, which is part of the Expo app (one map, not two).
- Fixed along the way: right after connecting, the Activity tab could say
  it couldn't get the history (it asked a moment before the bridge had said
  it keeps one). And on the pair screen, tapping **Pair** again right after
  a wrong code did nothing for a second and a half.

## From milestone 5

- **Activity tab.** Pick a day (today, yesterday, back 30 days) and, if
  there's more than one of you, a person. **Time in each room** shows a bar
  per room, longest first, with the time at the end of each bar.
  **Timeline** lists each room visit, newest first ("Kitchen · 8:02 –
  8:15 AM · 13 min"), the room you're in now as **still there**, and
  **Away or not seen** for stretches of 10 minutes or more when your phone
  wasn't in any room.
- **What's recorded** (your answers): room visits only, for household
  members only (not "Person or pet" dots), kept for 30 days. A visit counts
  once you've been in a room for 30 seconds, so walking through the hallway
  isn't one. Positions are never stored.
- **Kept on the bridge**, one file per day in its data folder, readable only
  by you. Phones fetch a day when you open the tab and don't keep it.
  Change how long with `HISTORY_DAYS` in `.env` (or the add-on's
  `history_days`).
- **Delete it**: **Delete activity history** at the bottom of the Activity
  tab (it asks first), or on the bridge's setup page under **Activity
  history**. Every phone showing it updates at once. Removing a person on
  the setup page deletes their visits too.
- **Going up and down.** When you change floors, the map stays on the floor
  you picked (your answer), and the floor tabs count who's on each: go
  upstairs and **Upper** shows **1**. Your dot moves floors when Bermuda puts
  your phone in a room upstairs.
- **The pretend Home Assistant has an upper floor**: Juan goes up the stairs
  from the living room to a loft (with a radar) and a guest room (without
  one), then back down. See [below](#trying-it-without-your-home-assistant)
  for drawing it.
- **The demo** has 30 made-up days of history, and Alex and Robin use the
  stairs.

## From milestone 4

- **One dot per person.** The bridge puts your dot where the radar sees you
  in the room your phone is in, and moves it smoothly: small jitter is
  ignored, real moves glide. Who's home says **Phone + radar**.
- **Your name only in your phone's room** (the rule you chose). Walk into a
  room and your dot keeps your name while Bermuda catches up (up to 20 s).
  If your phone then says another room, that dot becomes a "?" at once. When
  your phone arrives in a room, it takes the body that walked in a few
  seconds earlier (Bermuda is late), not one that was there all along.
- **"Person or pet."** Anyone a radar sees that no phone accounts for (a
  visitor, someone who left their phone in another room, your dog) is a
  dashed **?** dot called "Person or pet", **Radar only**. People tab →
  **Dots without a phone**: **Show as "Person or pet"** or **Hide**. Hidden
  dots are still tracked on the bridge, so the dog can't take your name.
- **Sitting still.** An LD2450 stops seeing people who don't move. Your dot
  stays where it last saw you, slightly faded, with **Last seen by radar ·
  Still for 12 min**, for as long as your phone says that room. When you get
  up, the radar's first reading by that spot is you. A dog walking past
  doesn't take your name, even if the radar misses the dog for a moment
  just as you stand.
- **Phone only.** In a room without a radar (or one that hasn't seen you),
  you're at the room's centre with a dashed ring, as in milestone 2.
- **Readings: off / on** under the map. The raw yellow circles are hidden
  once there are dots; turn them on to check your radars.
- **The demo runs through the same fusion**, with noisy readings, missed
  readings and late Bermuda rooms.
- **The pretend Home Assistant has a dog** pottering about the living room,
  Juan sits on the sofa for 45 s (the radar loses him after 8 s), each radar
  reports up to three targets, and 5% of readings are missed.

How it decides, and how well it did on simulated sensors, is in
[`docs/PLAN.md`](docs/PLAN.md#sensor-fusion-milestone-4).

## From milestone 3

- **Draw a floor on a measured grid**, no picture needed. Pick the floor's
  outside size (40 × 30 ft to start, change it any time) and draw on a grid
  of 1 ft squares with a heavier line every 5 ft. Corners snap to the grid,
  to walls and to other rooms' corners, so rooms come out exact (11 ft ×
  12 ft, not 10 ft 11 in).
- **Or trace a picture** of your plan, as before: set the scale from one wall
  you know, then draw the rooms on top.
- **Feet and inches**, or metres, chosen at the top of the plan list.
  Lengths go in separate ft and in boxes.
- **Rooms of any shape.** Rectangles by dragging, or "Any shape" by tapping
  each corner (for L-shaped rooms). Then drag corners, tap **+** on a wall to
  add a corner, drag a room to move it, or type a rectangle's width and depth.
  Pinch and drag with two fingers to zoom and move the plan.
- **Radars on the plan.** Tap where the radar is: it sticks to the nearest
  wall and turns to face into the room. Drag it along the wall, drag the
  round handle (or tap ±15°) to turn it. The editor draws what it covers
  (6 m, 120°) and its live readings, so you can walk in front of it and check
  the dot lands where you're standing.
- **Raw radar readings on the map** as yellow circles (milestone 4 turns
  these into people and puts the circles behind a **Readings** button).
- **One plan for every phone.** The plan and its pictures are kept on the
  bridge and sent to every paired phone. Changes made away from home are
  shared when the phone reconnects. If two phones changed the plan at the
  same time, the second one asks which plan to keep.
- **Sensors tab**: each radar says where it is on the plan, with a button to
  place or move it.
- **The pretend Home Assistant has radars now**, and a sample house in feet
  ([`docs/sample-plan.png`](docs/sample-plan.png)) to draw or trace.

## From milestone 2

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

## From milestone 1

- **Try demo**: a fictional two-floor sample house with two simulated people
  and a visitor that only the radar sees.
- **My house**: until you pair the bridge, "Juan" walks around your plan on
  simulated data.
- **Live map**: dots with initials that move smoothly, fading trails, tinted
  occupied rooms, a dashed grey "?" for radar-only targets, and "phone only"
  dots at the room centre.
- **Who's home**: name, room, source (phone + radar / radar only / phone only)
  and status ("In room for 5 min", or Walking / Still once radars join).
- Floor switcher, pause/resume, legend, and the bottom tabs Map / People /
  Activity / Sensors.
- Dark theme. Respects the system "Reduce motion" setting (no trails, no
  gliding).
- **Web dashboard**: a placeholder until milestone 6.

## Repository layout

```
HomeRadar/
├── apps/
│   ├── mobile/      Expo + Expo Router: the main app (iOS, Android, web preview),
│   │                and the wall-screen dashboard (app/dashboard.tsx) in its web build.
│   │                modules/bridge-discovery: its own native code (Swift, Kotlin)
│   │                that finds bridges with Bonjour. eas.json and release.json:
│   │                store builds
│   ├── bridge/      Node service + the HomeRadar app for Home Assistant (addon/)
│   └── relay/       Cloudflare Worker for remote access (optional, your own account)
├── esphome/         The room box program (homeradar-room.yaml) and a room's own
│                    file (example-room.yaml); tests/ validates them with ESPHome
├── scripts/         release-pi.mjs: builds the homeradar-release branch
├── packages/
│   └── core/        Pure TypeScript: geometry, plan editing, simulator,
│                    fusion and smoothing, activity history, Home Assistant
│                    parsing, pairing and encryption, protocol, connections,
│                    entitlements. Vitest tests.
└── docs/
    ├── PLAN.md      Architecture and milestones
    ├── PROTOCOL.md  How the app and bridge pair and talk (encryption included)
    ├── PRIVACY.md   Every piece of data the app handles, and the store privacy answers
    ├── PRIVACY-POLICY.md  The privacy policy for the store listings
    ├── sample-plan.png  The sample house's main floor (32 × 24 ft) the pretend Home Assistant plays
    └── sample-plan.svg  The same, as a drawing (pnpm --filter @homeradar/bridge sample-plan)
```

## From a blank memory card to your dot on the map

Everything from a new Raspberry Pi to seeing yourself move on your floor
plan, with an iPhone. There's no typing commands: it's all clicks in Home
Assistant and the HomeRadar app. Plan on an afternoon for the Pi and the
first room, then about 20 minutes for each room after that (steps 4–7).

> **Before you start:** step 11 installs HomeRadar from the
> `homeradar-release` branch, and the room boxes get their program from it
> too (step 5). That branch is published when you say so; until then, step 5
> can't fetch the room program and step 11 won't find the app.

### 0. What to buy

For the house:

- **Raspberry Pi 5, 4 GB of memory or more.** It runs Home Assistant,
  Bermuda, ESPHome and HomeRadar together; 4 GB leaves them room.
- **The official Raspberry Pi 27 W USB-C power supply.** A weaker one makes
  the Pi restart at random and starves its USB ports, which power the room
  box while you give it its program.
- **A case with a fan.** The Pi 5 gets hot, most of all on a room box's
  first build.
- **A microSD card, 32 GB or more, rated A2.** Home Assistant recommends it:
  A2 cards cope with the small writes Home Assistant makes all day.
- **An Ethernet cable** to your router (steadier than Wi-Fi, and Home
  Assistant recommends it), and **a microSD card reader** if your Mac has no
  slot.

For each room:

- **An Espressif ESP32-DevKitC-32E board.** Espressif's own ESP32 board,
  with Wi-Fi and Bluetooth, and its pins come already soldered on, so the
  wires push straight on. Get the **32E** (the older 32D is fine too), not
  the **VE**: its pins 16 and 17 are taken by its extra memory. The room
  program is set up for it. (Other boards with an ESP32-WROOM-32 work too,
  30-pin ones included: step 4 gives their pin names.)
- **An HLK-LD2450 radar, with its cable.** It sees up to 3 people in the
  room and where each one is.
- **4 female-to-female jumper wires** to connect the two, no soldering.
- **A USB cable that fits the board and carries data**, not one that only
  charges (micro-USB on the DevKitC, USB-C on many others). It gives the box
  its program from the Pi (step 5).
- **A USB power adapter** to keep the box on in its room (any phone charger
  will do).
- Optionally **a small plastic case**. The radar sees through plastic, but
  not through metal.

You don't need a spare board for your iPhone's key (step 9): if the Mac way
doesn't work, a room box can do that job first.

### 1. Install Home Assistant OS

**Write Home Assistant to the card on your Mac.**

1. On the Mac, open
   [Home Assistant's Raspberry Pi page](https://www.home-assistant.io/installation/raspberrypi/)
   and download the **Home Assistant Installer** app.
2. Put the microSD card in the Mac. In the Installer choose **Raspberry Pi
   & other boards**, then **Raspberry Pi 5**, then your card, and write it.
3. Put the card in the Pi, connect the Pi to your router with the Ethernet
   cable, and only then plug in its power.
4. Wait about 20 minutes: the first start downloads the newest Home
   Assistant. Then open http://homeassistant.local:8123 on the Mac.

**You should see:** a Home Assistant page that says it's preparing, then
asks you to create an account.
**If not:** give it another 10 minutes. Check the Ethernet port's lights on
the Pi. If `homeassistant.local` doesn't open, find the Pi in your router's
list of devices and open `http://<its address>:8123`. If the Installer says
writing failed, try another card.

### 2. First start

**Make your account and one area per room.**

1. Create your account and follow the welcome pages.
2. Go to **Settings → Areas, labels & zones → Create area** and make one
   area for each room you'll draw in HomeRadar, named as you'll name the
   rooms ("Kitchen", "Living Room"…).
3. Give the Pi's own Bluetooth an area: **Settings → Devices & services →
   Bluetooth**, open the adapter's device, then the pencil, and choose the
   room the Pi sits in. Bermuda uses it as one more listener.

**You should see:** your rooms under **Areas**, and the Pi's Bluetooth in
the room you chose.
**If not:** if **Bluetooth** isn't listed yet, restart once (**Settings →
System →** the power icon, top right **→ Restart Home Assistant**).

### 3. Install ESPHome Device Builder

**Add the app that gives room boxes their program.**

1. **Settings → Apps → Install app**, search for **ESPHome Device
   Builder** and open it.
2. **Install**, then **Start**, and turn on **Show in sidebar**.

**You should see:** **ESPHome Builder** in the sidebar, and an empty page
with **+ New device** when you open it.
**If not:** open the app's **Log** tab; if it's still installing, wait a
minute and refresh.

### 4. Build a room box

**Connect the radar to the board with the 4 wires.** The pins are printed
next to them on both boards.

```
5V (or VIN)   → LD2450 5V
GND           → GND
16 (or RX2)   → TX
17 (or TX2)   → RX
```

TX goes to RX and RX to TX: the crossing is on purpose. Boards print the
same pins in different ways:

- **5V** is marked **VIN** on 30-pin boards. Don't use **3V3**: the radar
  needs 5V.
- **16** may be printed **IO16** or **RX2**, and **17** may be **IO17** or
  **TX2**.
- Don't use the pins marked **TX** and **RX** (or **TX0** and **RX0**):
  they carry the board's own USB connection.
- Any **GND** pin will do.

**Check your Wi-Fi is 2.4 GHz.** The board can't join a 5 GHz network. If
your router has one name for both bands, that's fine; if it has a separate
"5G" network, you'll use the other one.

**You should see:** four wires, each from a pin to its partner in the table.
**If not:** a wire that wobbles on its pin is the usual cause of "Radar not
answering" later: swap it for another.

Where to put it comes later, once you can see it working: see
[Placing radars](#placing-radars).

### 5. Give the box its program

**Make the box's file in ESPHome Builder and install it over the Pi's USB.**

1. Open **ESPHome Builder** and choose **+ New device**. If it asks for
   your Wi-Fi, give it your 2.4 GHz network. Name the box after its room
   with `-radar` on the end, lower case with dashes: `kitchen-radar`. If it
   asks which kind of board, choose **ESP32**. Skip installing for now.
2. On the new box, choose **Edit**. Its file has an `api:` part with a
   `key:` line that ESPHome made for this box, and an `ota:` part. Replace
   the file with this (it's [`esphome/example-room.yaml`](esphome/example-room.yaml)),
   change the two names, and put your own `key:` line back:

   ```yaml
   substitutions:
     name: kitchen-radar
     friendly_name: Kitchen Radar
     # Your board. esp32dev is Espressif's ESP32-DevKitC, the guide's board,
     # and fits most other ESP32 boards.
     board: esp32dev

   packages:
     homeradar:
       url: https://github.com/wackymallard/portafolio
       ref: homeradar-release
       files: [esphome/homeradar-room.yaml]
       refresh: 1d

   # Keep the lines ESPHome generated for you: your box's own key. It also
   # protects updates over Wi-Fi.
   api:
     encryption:
       key: "keep the key ESPHome generated here"

   ota:
     - platform: esphome
       encryption:
   ```

   **Save.** The HomeRadar room program ([`esphome/homeradar-room.yaml`](esphome/homeradar-room.yaml))
   does the rest: the radar, the Bluetooth listening, and the box's health.
3. Check **Secrets** (top right of ESPHome Builder) has your Wi-Fi as
   `wifi_ssid` and `wifi_password`.
4. Plug the box into one of the Pi's USB ports.
5. Choose **Install → Plug into the computer running ESPHome Device
   Builder** and pick the port that appeared.

The first build takes about 10 minutes, because the Pi downloads the tools
for the board; after that, builds take a minute or two.

**You should see:** the log ends with the box starting up, and
`kitchen-radar` shows **Online** in ESPHome Builder. Unplug it from the Pi
and plug it into its own power in the room.
**If not:**
- No port to pick: try another cable (some only charge), or the way round
  it: **Install → Manual download**, then on the Mac open
  https://web.esphome.io in Chrome, **Connect**, choose the board and
  install the file you downloaded.
- The install stops at **Connecting…**: hold the board's **BOOT** button
  until it starts writing, then let go. Some boards need this.
- The build says it can't get `homeradar-room.yaml`: the release branch
  isn't published yet (see the note at the top), or the Pi isn't online.

### 6. Add it to Home Assistant

**Let Home Assistant take the box, and put it in its room.**

1. **Settings → Devices & services.** Under **Discovered**, the box
   (`kitchen-radar`) waits: **Add**.
2. If it asks for a key, copy the `key:` from the box's file in ESPHome
   Builder.
3. Choose its area (Kitchen).

**You should see:** the box's page with **Target 1 XY** to **Target 3
XY**, **Radar Link**, **Radar Firmware**, **WiFi Signal** and **Bluetooth
Heard**.
**If not:** **Add integration → ESPHome** and type `kitchen-radar.local`.
Forgot the area? The HomeRadar setup page will say so in step 11.

### 7. Check the radar

**Make sure the radar's firmware is new enough, then turn off its own
Bluetooth.**

1. On the box's page, **Radar Firmware** must be `V2.02.23090617` or
   later. If it's older, install **HLKRadarTool** from the App Store on your
   iPhone, stand near the box, connect to the radar in the app and update
   it. (It uses the radar's own Bluetooth, which is on until the next step.)
2. Turn **Radar Bluetooth** off on the same page. HomeRadar doesn't need
   it.
3. Walk in front of the radar.

**You should see:** **Radar Link** on, and **Target 1 XY** changing as you
move, like `-320,1850`: millimetres to the left (minus) or right of the
radar, then away from it. It says `NA` when nobody's there.
**If not:**
- **Radar Link** is off: the board can't hear the radar. Check the 4 wires,
  with TX and RX crossed.
- Always `NA`: stand between half a metre and 4 m in front of it, and
  check the firmware again.

Repeat steps 4–7 for each room.

### 8. Stop Home Assistant saving radar readings

**Keep the radar's 4 readings a second out of Home Assistant's history.**
HomeRadar reads them live; saving them would fill the memory card and wear
it out.

1. **Settings → Apps → Install app → File editor → Install → Start**, and
   turn on **Show in sidebar**.
2. Open **File editor**, then `configuration.yaml`, and add at the end (if
   it already has a `recorder:` part, add the `exclude:` lines under it):

   ```yaml
   recorder:
     exclude:
       entity_globs:
         - sensor.*_target_*
   ```

3. Save. Then **Developer tools → YAML → Check configuration**, and
   **Restart**.

**You should see:** **Check configuration** says it's valid, and after the
restart a **Target 1 XY** sensor's history stays empty while you walk past.
**If not:** the check points at the line: it's usually the spaces (two per
level, no tabs).

### 9. Your iPhone's Bluetooth key

**Give Home Assistant the key that follows your iPhone.** iPhones change
their Bluetooth address every few minutes so shops can't track them. Home
Assistant follows yours with **Private BLE Device**, which needs your
iPhone's key (its IRK). These steps are the ones in
[Home Assistant's Private BLE Device page](https://www.home-assistant.io/integrations/private_ble_device/).

On a Mac signed in to the same Apple Account (iCloud) as the iPhone:

1. On the iPhone, note its Bluetooth address: **Settings → General →
   About → Bluetooth**.
2. On the Mac, open **Keychain Access**. On macOS 26 choose **Local Items**
   on the left; on older macOS, **iCloud**.
3. Type **Bluetooth** in the search box. Click each entry in turn: the one
   whose **Account** shows `Public:` and your iPhone's Bluetooth address is
   yours (skip ones that start with `Random`).
4. Tick **Show password** and type your Mac's password. In the text that
   appears, copy the value after **Remote IRK**.
5. In Home Assistant: **Settings → Devices & services → Add integration →
   Private BLE Device**, paste it as it is, and keep the iPhone nearby and
   unlocked.

**You should see:** your iPhone as a device, with a signal strength, within
a minute or two.
**If not:** the key was from another device: try the next Bluetooth entry.
No luck at all? Use a board (before step 5, or a room box you then give its
program again) with the community
[IRK Capture](https://github.com/KyleTeal/irk-capture) ESPHome program:
pair the iPhone with it from the iPhone's Bluetooth settings, and it shows
the key in Home Assistant. While it runs IRK Capture, that board isn't a
room box; give it its room program (step 5) afterwards.

Android phones: Home Assistant's
[Private BLE Device page](https://www.home-assistant.io/integrations/private_ble_device/)
has ways to get an Android phone's key too.

### 10. Bermuda

**Install Bermuda, which works out which room your iPhone is in.**

1. **Settings → Marketplace**, search for **Bermuda BLE Trilateration**,
   **Download** it, and restart if asked.
2. **Settings → Devices & services → Add integration → Bermuda BLE
   Trilateration.**
3. Open Bermuda, **Configure**, and tick your iPhone (the Private BLE
   device from step 9) in its list of devices to track.

**You should see:** a sensor ending in `_area` (**Developer tools →
States**, filter `_area`) that names the room you're in, and changes a few
seconds after you walk into another room.
**If not:** check each room box's **Bluetooth Heard** is above 0 and each
box has an area. iPhones can go quiet while locked: unlock yours and wait a
moment.

### 11. Install HomeRadar in Home Assistant

**Add the HomeRadar repository and install the app.**

1. Open
   [this link to add the repository to your Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fwackymallard%2Fportafolio%23homeradar-release),
   or by hand: **Settings → Apps → Install app → ⋮** (top right) **→
   Repositories**, paste `https://github.com/wackymallard/portafolio#homeradar-release`
   and **Add**.
2. Find **HomeRadar Bridge** in the list of apps: **Install**, **Start**,
   and turn on **Show in sidebar**.
3. Open **HomeRadar** in the sidebar. **Room sensors** lists each box with
   its readings, Wi-Fi and Bluetooth. Anything red says what to fix. `0.0
   readings/s` in an empty room is normal: readings only come when someone
   moves.
4. Under **Phone sensors found**, type your name next to your `_area`
   sensor and tap **Add person**.

**You should see:** **Connected to Home Assistant** under **Home Assistant**, every box under **Room
sensors**, and you under **People**.
**If not:** no HomeRadar Bridge in the list: the release branch isn't
published yet, or try **⋮ → Check for updates**. A box missing from **Room
sensors**: see [Radars](#radars-esphome--hlk-ld2450) for the names
HomeRadar looks for.

The app's own page in Home Assistant has the rest:
[`apps/bridge/addon/DOCS.md`](apps/bridge/addon/DOCS.md).

### 12. The app

**Pair your iPhone and draw your house.**

1. In HomeRadar on the iPhone, tap **Pair with bridge** and choose your
   bridge. Tap **Approve** on the setup page if the six-digit code matches.
2. In **Plan**, draw or trace your floors ([Making your floor plan](#making-your-floor-plan)),
   name the rooms like your areas (or link them in the app), and place each
   radar on its wall, facing into the room ([Placing radars](#placing-radars)).

**You should see:** **Live** at the top of the map.
**If not:** see [Pair your phone](#4-pair-your-phone).

### 13. Walk around

**Your dot follows you:** Bermuda says which room, the radar says where in
it. Then work through [What to check](#what-to-check) (the list under
"When your radars and Pi arrive") and tell me what you see, so I can tune
it.

## Requirements

- Node.js 22 or newer: the LTS version from nodejs.org. Installing it with
  nvm is fine.
- pnpm: `npm install -g pnpm`. It switches itself to the version pinned in
  `package.json`. (`corepack enable` also works, but only on Node 22 to 24:
  newer Node versions no longer include Corepack.) On a Mac where Node came
  from the nodejs.org installer rather than nvm, you may need
  `sudo npm install -g pnpm`.
- To run on a phone: **Expo Go for SDK 58** from the App Store or Play Store,
  or HomeRadar's own development build (see
  [A development build](#a-development-build-finds-the-bridge-by-itself)).
  Only the development build finds the bridge on your Wi-Fi by itself; in
  Expo Go you type the bridge's address (or scan its QR code).
- A Home Assistant **long-lived access token** for running the bridge on your
  computer (see below). The HomeRadar app in Home Assistant doesn't need one.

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

The app sends nothing anywhere but your bridge (and, if you turn it on, your
own relay). Some developer tools send anonymous usage statistics from your
Mac by default. This repository's `pnpm build`, `pnpm test`, `pnpm typecheck`
and `pnpm dev` turn Turborepo's off, the dashboard build turns Expo's off,
and the relay's settings turn Wrangler's off. To turn them off for good, run
this once:

```bash
pnpm turbo telemetry disable
```

and add `export EXPO_NO_TELEMETRY=1` to your `~/.zshrc`.

## Running

| What | Command |
| --- | --- |
| Mobile app (scan the QR code with Expo Go) | `pnpm mobile` |
| Mobile app in a browser (the dashboard is at `/dashboard`) | `pnpm web` |
| Bridge on your computer (setup page: http://localhost:8099) | `pnpm bridge` |
| Build the wall-screen dashboard, which the bridge then serves at http://localhost:8099/app/dashboard | `pnpm dashboard` |
| Relay on your computer, to try remote access without Cloudflare (http://127.0.0.1:8787) | `pnpm relay:dev` |
| Put the relay on your Cloudflare account ([below](#away-from-home-remote-access)) | `pnpm relay:deploy` |
| Build the Home Assistant app, dashboard included | `pnpm addon` |
| Publish the Home Assistant app and room program (a local branch; `--push` to publish) | `pnpm release:pi` |
| Pretend Home Assistant, to try the bridge without yours | `pnpm --filter @homeradar/bridge fake-ha` |
| Redraw `docs/sample-plan.svg` | `pnpm --filter @homeradar/bridge sample-plan` |
| All tests | `pnpm test` |
| Type-check everything | `pnpm typecheck` |

Your phone and computer must be on the same Wi-Fi for Expo Go to reach the
dev server.

## Connect your Home Assistant

The bridge runs on your Mac for now. It needs your Mac to be awake and the
terminal open; the HomeRadar app in Home Assistant
([guide step 11](#11-install-homeradar-in-home-assistant)) runs all the time.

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

1. In HomeRadar on your phone, tap **Pair with bridge** on the first screen.
2. **Development or store build**: your bridge shows up under **Bridges on
   your Wi-Fi** within a few seconds (on iPhone, allow Local Network when
   asked). Tap it. **Expo Go**: type the address the setup page shows under
   **Paired phones** (something like `192.168.1.20`) and tap **Ask to pair**.
3. The phone shows a six-digit code, and a request appears on the setup page
   under **Paired phones** ("iPhone wants to pair") with a code. If the two
   are the same, click **Approve**. If they aren't, click **Decline**:
   something else answered.
4. The app opens your house with a green **Live** chip, and the setup page
   lists the phone as "iPhone".

Or with a QR code: click **Pair with a QR code** on the setup page (it works
for 15 minutes and for one phone), tap **Use a QR code instead** in the app,
and scan it **inside HomeRadar** (the iPhone Camera app can't open these
codes), or paste the link under it.

### 5. Match your rooms to your areas

People appear in the room whose name matches their Bermuda area: a room
called "Living room" matches the area "Living Room". When you draw rooms
with the bridge connected, the app suggests your area names.

For a room with a different name, tap it in the plan editor and pick its
**Home Assistant area**. Renaming a room keeps the area it was matched to.
Someone in an area with no room shows in Who's home as "Office · not on your
plan".

### 6. Put your radars on the plan

See [Placing radars](#placing-radars) below.

### 7. Check the raw values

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

The pretend Home Assistant plays the sample house in
[`docs/sample-plan.png`](docs/sample-plan.png): a 32 × 24 ft floor with the
areas Kitchen, Living Room, Bedroom and Office (the bath has no area), an
LD2450 radar in each of those four rooms, Juan walking between them, and a
dog pottering about the living room. Juan's phone's Bermuda area follows a
few seconds late. The radars see him straight away, but lose him once he
has been still for 8 s, as a real LD2450 does (he sits on the sofa for
45 s). Then he takes the stairs from the living room up to a 22 × 12 ft
upper floor: the Loft (with a radar) and the Guest Room (no radar, so he's
"phone only" there), and comes back down to the kitchen. One loop takes
about 4 minutes. Values typed before
`pnpm bridge` override the ones in `.env`.

To see him on a map, make the sample house's plan. Drawing it is the quickest:

1. On the first screen tap **Open my house**, then **Make a plan for Main**
   (later: **Edit floor plans** → **Main**). Choose **Draw it on a grid**. Type **32 ft** wide and **24 ft** deep and tap **Start drawing**.
2. **Rectangle**: drag from corner to corner for each room, using the
   picture's sizes. Kitchen 0–11 ft across and 0–12 ft down; Living Room
   11–32 ft by 0–12 ft; Bedroom 0–15 ft by 12–24 ft; Bath 26–32 ft by
   17–24 ft. Name each one (your area names are offered).
3. **Any shape** for the L-shaped Office: tap (15, 12), (32, 12), (32, 17),
   (26, 17), (26, 24), (15, 24) ft, then the first corner again.
4. **Next: place the radars.** Put each radar where the blue bar is in the
   picture: Kitchen top wall at 5½ ft, Living Room top wall at 21½ ft,
   Bedroom bottom wall at 7½ ft, Office left wall 6 ft down from its top.
   Each one turns to face into its room.
5. **Done, show the map.** Juan's blue **J** follows him, and the dog is a
   dashed **?** ("Person or pet"). On the sofa Juan's dot stays put with
   **Last seen by radar**. Tap **Readings: off** to see the raw yellow
   circles as well.
6. **The upper floor** (milestone 5): **Edit floor plans** → **Upper** →
   **Draw it on a grid**, **22 ft** wide and **12 ft** deep. Rectangles:
   Loft 0–12 ft across and 0–12 ft down, Guest Room 12–22 ft by 0–12 ft.
   Put one radar on the Loft's top wall at 6 ft. The Guest Room has none.
7. Watch the map while Juan goes upstairs: it stays on **Main**, and the
   **Upper** tab shows **1**. Tap **Upper** to see him there. After a loop,
   open the **Activity** tab: Kitchen, Living Room, Bedroom, Office, Loft
   and Guest Room, each a minute or less (the pretend day is quick).

To trace the picture instead, get it onto your iPhone: open the file on your
Mac (Finder, `HomeRadar/docs`), right-click it, choose **Share → AirDrop** and
pick your phone; it saves to Photos. Then **Main** → **Trace a picture** →
**Photos**, put the scale pins on the two ends of the top wall (outside
corners), type **32** ft and tap **Set scale**. Draw the rooms on top.

### Without Home Assistant (early)

The bridge can also talk to the room boxes itself: the first step toward a
kit that doesn't need Home Assistant. It's off unless you turn it on, and
people show as unnamed dots for now. See [`docs/KIT.md`](docs/KIT.md).

## Wall screens (the dashboard)

The dashboard is a web page, so any tablet or computer with a browser can
show it. Build it once (and again after updating HomeRadar), then restart the
bridge:

```bash
pnpm dashboard
```

1. On the bridge's setup page (http://localhost:8099), scroll to **Wall
   screens** and click **Pair a screen**.
2. Two QR codes appear. **At home** is the bridge's own address
   (`http://<your Mac>:8099/app/dashboard#pair=…`) and works on your Wi-Fi.
   **Anywhere** goes through your relay (`https://…workers.dev/app/…`) and
   appears once [remote access](#away-from-home-remote-access) is on. Scan
   one with the tablet's camera, or open **Copy the address** and type it
   into the tablet's browser. Each code is for one screen and has to be
   used within 15 minutes. It holds that screen's key, so treat it like a
   password.
3. The screen pairs itself, removes the code from the address bar, and shows
   the map. Bookmark the page or add it to the home screen: after pairing,
   the address without the code is enough (`…/app/dashboard`).
4. The screen appears on the setup page as **Screen 1** under **Wall
   screens**. **Remove** cuts it off at once, for example if a tablet goes
   missing, because anyone who can use that browser can see the map.

Which address to use:
- A tablet that stays at home: either works. The **Anywhere** one can keep
  the screen on by itself (browsers only allow that on https pages), and
  needs your internet connection. The **At home** one works even when the
  internet is down, but the tablet's own setting must keep it awake.
- A computer you take with you: **Anywhere**.

Keeping it on the wall:
- **iPad**: Settings → Display & Brightness → **Auto-Lock → Never**, and keep
  it charging. Settings → Accessibility → **Guided Access** keeps it on
  Safari. In Safari, the **aA** button → **Hide Toolbar** gives the map more
  room.
- **Android or Fire tablet**: set the screen timeout to its longest, or turn
  on **Stay awake** (while charging) in Developer options. A kiosk browser
  app also works.
- The **⤢** button goes full screen where the browser allows it (not on
  iPhone; on iPad, hiding Safari's toolbar is the closest).
- From 11 PM to 6 AM the dashboard dims to a dark clock. Tap it to see the
  map for 2 minutes.

The dashboard is the same map as the phone app, so the plan has to be made
in the phone app first; a screen always shows the bridge's plan.

## Away from home (remote access)

Your phone normally talks straight to the bridge on your Wi-Fi. Away from
home it can go through a relay: a small program on Cloudflare. The relay
passes along encrypted messages between your phone and your bridge; it
doesn't have the keys, so it can't read positions, names or your plan. It's
off until you turn it on, and the bridge connects out to it, so there's
nothing to open on your router.

From milestone 8 there are two kinds of relay:

- **The shared HomeRadar relay**, which you run once for everyone who uses
  the app (with RevenueCat's secret key, see
  [Subscriptions](#subscriptions-plus-and-pro)). It only lets in bridges with
  Plus or Pro. Its address is the default on every bridge's setup page once
  you put it in `RELAY_URL` (computer) or the app's `relay_url`.
- **Your own relay** on your own Cloudflare account, deployed the same way
  but without the secret key. It checks no plans. That's how milestones 6
  and 7 worked, and how you can try remote access before the stores are set
  up.

The steps below deploy a relay either way.

### Set it up (once, on your Mac)

1. Make a free account at [dash.cloudflare.com](https://dash.cloudflare.com/sign-up)
   and turn on two-factor login (My Profile → Authentication). The
   dashboard's "Anywhere" page is served from this account, so protect it
   like your email.
2. In the `HomeRadar` folder, sign Wrangler (Cloudflare's tool, already
   installed by `pnpm install`) in to your account. It opens your browser;
   click **Allow**:

   ```bash
   npx wrangler login
   ```

3. Put the relay (and the dashboard) on your account:

   ```bash
   pnpm relay:deploy
   ```

   The first time, Cloudflare may ask you to pick a `workers.dev` subdomain,
   which becomes part of the address. At the end Wrangler prints the
   relay's address, like `https://homeradar-relay.<your-subdomain>.workers.dev`.
   Opening it in a browser shows the dashboard's pairing page.
4. On the bridge's setup page, under **Remote access**, paste that address
   (it's already there if `RELAY_URL` / `relay_url` is set) and click **Turn
   on**. After a moment (reload the page) it says **On: connected to
   homeradar-relay.…workers.dev**. With the shared relay and no plan yet, it
   says **On, but waiting for a plan** instead, and connects within a few
   seconds of a phone buying (or restoring) Plus or Pro.
5. Open HomeRadar on your phone **at home once**, so it learns the relay
   from the bridge (phones paired from now on get it in their QR code).
   The start screen says **Away from home: through the relay …**.
6. Try it: turn off your phone's Wi-Fi. Within half a minute (the app first
   has to notice the Wi-Fi connection is gone) the chip says **Live ·
   remote**. Turn Wi-Fi back on and, within a minute, it says **Live**
   again.

Run `pnpm relay:deploy` again after updating HomeRadar, so the dashboard
served from the relay is the new one. **Turn off** on the setup page
disconnects the bridge from the relay at once; phones and screens away from
home then say the bridge isn't connected to the relay. Turning it back on
uses the same address and relay id, so nothing needs pairing again. To
remove the relay from Cloudflare completely, turn it off on the setup page,
then:

```bash
cd apps/relay && npx wrangler delete
```

**With Expo Go**, the app's own code comes from your Mac's dev server, so
away from home: leave the app open as you go (it keeps running), or start
the dev server with `pnpm --filter @homeradar/mobile start --tunnel`, which
goes through Expo's servers. A real App Store or TestFlight build won't
need either. The bridge on your Mac also has to stay running and awake,
which is why it'll live on the Pi.

**Free plan limits.** Cloudflare's free plan easily covers phones checking
in now and then. A screen away from home showing the map all day uses a
good part of the daily allowance; when a daily limit is reached the relay
stops until the next day (nothing is ever charged). Usage is under
**Workers & Pages → homeradar-relay** in Cloudflare's dashboard. The
numbers are in [`docs/PLAN.md`](docs/PLAN.md#6-remote-access-and-the-web-dashboard-done).

### Try it without Cloudflare

`pnpm relay:dev` runs the same relay on your Mac at http://127.0.0.1:8787
(in Cloudflare's own runtime). Paste `http://127.0.0.1:8787` into **Remote
access** and turn it on. Only your Mac can reach that address, so try it with
the dashboard on your Mac: **Pair a screen**, then open the **Anywhere**
address in your Mac's browser. It may say **Live** rather than **Live ·
remote**, because it finds the bridge on your Mac directly first. To force
the relay, put `BRIDGE_PUBLIC_HOST=192.0.2.1` (an address that doesn't
exist) in `.env`, restart the bridge and pair a new screen: that screen then
shows **Live · remote**. Remove the line afterwards, and remove that screen.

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

Since milestone 7, `pnpm mobile` starts in development build mode. To open
the project in Expo Go instead, press **s** in the terminal, then scan.

### A development build (finds the bridge by itself)

Expo Go can't run HomeRadar's own native code, which finds the bridge on
the Wi-Fi. A development build is HomeRadar itself plus Expo's developer
menu. It's built once on Expo's servers; after that, `pnpm mobile` loads
your latest code into it, the same way Expo Go does. Use the same free Expo
account as for Expo Go.

1. Sign in: `pnpm eas login`. (`pnpm eas` runs Expo's build tool with its
   usage reports switched off; the first run downloads it.)
2. Link the project once: `pnpm eas init`. It creates "homeradar" on your
   Expo account and prints its project ID; it may say it can't edit
   `app.config.ts`, which is expected. Put the ID and your Expo username in
   `apps/mobile/release.json` as `easProjectId` and `expoOwner`.
3. Build:
   - **Android phone**: `pnpm eas build --profile development --platform android`.
     When it's done, open the link it prints on the phone and install the
     app (allow installs from your browser when asked).
   - **iPhone Simulator on your Mac** (needs Xcode, no Apple account):
     `pnpm eas build --profile development-simulator --platform ios`, then
     `pnpm eas build:run --platform ios --latest`.
   - **Your own iPhone**: needs the Apple Developer Program and your own
     bundle ID in `release.json` (Expo registers it with Apple). Run
     `pnpm eas device:create` once to add the iPhone, then
     `pnpm eas build --profile development --platform ios`.
4. Run `pnpm mobile` and open HomeRadar on the phone: it lists the computer
   running the dev server. Tap it.

Builds before you pick a bundle ID use `com.example.homeradar`, which is
fine for testing. Only store builds refuse it.

### What to check

These are the things that could only be tested on a real phone, tablet or
account. Milestone 8 first (after [Subscriptions](#subscriptions-plus-and-pro)
steps 1–3, on a development or TestFlight build with a sandbox tester):

- [ ] **Plans** (start screen) shows Plus and Pro with your prices, lengths
      and any free trial, as the store has them. Tell me if anything says
      "Not on sale in your store right now".
- [ ] Buy Plus: the store's sheet, then **Thank you! Plus is on. … has it
      now**. The setup page's **Plan** card says Plus and when it renews.
- [ ] Remote access on the shared relay: **On, but waiting for a plan**
      before buying, **On: connected** within a few seconds after.
- [ ] Switch to Pro (iPhone: it should start at once; Android: the Plus
      subscription should stop billing). The setup page says Pro, and the
      Activity tab can go back further.
- [ ] Turn off renewal (**Manage subscription**) and let the sandbox period
      run out: the Activity tab says **Plus ended** (or Pro) and shows 24
      hours, the setup page says when older history goes, and remote access
      stops. In the sandbox that takes minutes, not a month.
- [ ] A second phone paired with the same bridge shows the plan without
      buying.
- [ ] **Restore purchases** on a phone that didn't buy (same store account):
      finds the plan.
- [ ] In RevenueCat's dashboard, the customer is the `hr_…` ID from the
      setup page, with no name, email or device identifiers.
- [ ] App Store Connect accepts the privacy label and the privacy manifest
      without warnings.

Milestone 7:

- [ ] The Android development build (or the iOS Simulator one) finishes on
      EAS. If it fails, paste me the error: HomeRadar's discovery code was
      checked against Android's real API here, but Xcode never compiled the
      iOS half.
- [ ] **Pair with bridge** lists your bridge within a few seconds. On iPhone,
      the Local Network question shows HomeRadar's own text.
- [ ] Tap it: the same code on the phone and the setup page, **Approve**,
      and **Live**. Try **Decline** and **Cancel** too.
- [ ] Turn Local Network off for HomeRadar (iPhone **Settings → Privacy &
      Security → Local Network**): the pair screen says so and has an
      **Open Settings** button.
- [ ] The home-screen icon (iOS: light, dark and tinted under **Edit →
      Customize**; Android: with themed icons on) and the splash screen.
- [ ] If your router ever gives the bridge a new address, the app goes back
      to **Live** within a minute or so without pairing again.

Milestone 6:

- [ ] `pnpm relay:deploy` works and prints your `workers.dev` address, and
      the setup page says **On: connected to …** after **Turn on**.
- [ ] Phone on mobile data (Wi-Fi off): **Live · remote** within half a
      minute, dots moving, **Activity** loads. Back on Wi-Fi: **Live**
      within a minute. Tell me how long each took.
- [ ] **iPad**: pair a screen with the **Anywhere** QR code using the
      camera. Both floors fit, the clock is right, and with Auto-Lock left
      on (say 2 minutes) the screen still stays on. Turn the iPad: the
      layout changes from side by side to stacked.
- [ ] Same with the **At home** code: works, but the screen goes to sleep
      unless Auto-Lock is **Never**.
- [ ] **Fire or Android tablet**: pairs and shows the map; tell me which
      browser you used.
- [ ] A computer away from home (or on a phone's hotspot): the **Anywhere**
      address shows **Live · remote**.
- [ ] At 11 PM the screen dims; a tap brightens it for 2 minutes.
- [ ] Remove a screen on the setup page: within a few seconds it says
      **This screen was removed**.

Milestone 5, with the pretend Home Assistant and the sample plan (both
floors):

- [ ] While Juan is upstairs the map stays on **Main**, and **Upper** shows
      **1**. Tapping **Upper** shows him in the loft or the guest room.
- [ ] **Activity** tab after a loop or two: his rooms in order, newest
      first, the room he's in now marked **still there**.
- [ ] The day arrows: back to **Yesterday** and further (empty for now),
      and no further than 30 days. **Back to today** returns.
- [ ] Stop the bridge (Ctrl+C) and start it again: the Activity tab still
      has the visits.
- [ ] **Delete activity history** asks first, then empties the tab. On the
      setup page, **Activity history** shows 0 visits.
- [ ] **Try demo** → **Activity**: 30 days of made-up days, with **Everyone**
      / **Alex** / **Robin** to switch between, and Alex's weekdays at work
      as **Away or not seen**.

When your Pi, radars and Bermuda are running:

- [ ] Go upstairs and down: how many seconds until your dot changes floor?
- [ ] After a normal day, does the Activity tab match where you were? Tell
      me about rooms it missed, or short visits that shouldn't be there.

Milestone 4, with the pretend Home Assistant and the sample plan:

- [ ] Juan's dot glides without jittering, and doesn't jump between him and
      the dog.
- [ ] When he sits on the sofa, his dot stays there with **Last seen by
      radar · Still for…**, and when he gets up it follows him again.
- [ ] The dog is a dashed **?**, called "Person or pet" in Who's home.
- [ ] People tab → **Hide**: the **?** dots go. Close Expo Go completely and
      reopen: still hidden. **Show as "Person or pet"** brings them back.
- [ ] **Readings: off / on** shows and hides the yellow circles.
- [ ] **Try demo**: Alex and Robin say **Phone + radar** most of the time,
      and the visitor is a **?**.

When your radars and Pi arrive (tell me what you see, so I can tune it):

- [ ] Sit still in front of a radar for a few minutes. Does the LD2450 lose
      you, and after how long? Does your dot stay with **Last seen by
      radar**?
- [ ] Walk between rooms and count how many seconds Bermuda's area takes to
      change. HomeRadar assumes about 4.
- [ ] Does the dog show as a **?**, and does it ever get your name?

Milestone 3:

- [ ] **Drawing**: one finger draws, two fingers pinch to zoom and move the
      plan, and the page doesn't scroll while you draw. The zoom buttons work.
- [ ] Corners snap to the grid and to walls where you expect, and not when
      you don't want them to. Tell me if snapping feels too strong or weak.
- [ ] **Any shape**: tapping corners and tapping the first one again closes
      the room. Dragging a corner or a whole room in **Select and edit**
      follows your finger.
- [ ] The ft and in boxes bring up a number keyboard and the keyboard
      doesn't hide them.
- [ ] **Trace a picture**: a photo from Photos and a file from Files both
      load, including a large one (over 4 MB).
- [ ] **Radars**: tapping places one on the nearest wall facing in; dragging
      it and its handle works with a finger.
- [ ] **Left and right**: stand to one side of a radar (not straight in front
      of it) and check the yellow dot is on the same side as you. If it's
      mirrored, tap **Left and right: normal** to swap it, and tell me,
      because then the default is wrong for your radars.
- [ ] A second phone (or after reinstalling Expo Go and pairing again) gets
      the same plan, pictures included.
- [ ] Close Expo Go completely and reopen: the plan, the units and the radars
      are still there.

Milestone 2:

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

Milestone 1:

- [ ] **Try demo**: dots glide, trails fade, **Pause** freezes them, the
      floor switcher shows Upstairs. Scrolling is smooth.
- [ ] **Reduce motion** on (iPhone: Settings → Accessibility → Motion):
      dots jump instead of gliding and there are no trails.
- [ ] **Scale**: you can drag both pins with a finger, and tapping moves the
      nearer pin.
- [ ] **Map**: a traced plan shows up dark. If it looks wrong (white, black or
      missing), tap **Plan: original** and note what you saw.
- [ ] Close Expo Go completely, reopen the app, and tap **Open my house**:
      your plan and rooms are still there.
- [ ] The bottom tab labels aren't cut off, and nothing hides behind the
      notch or the home bar.

If something fails, a screenshot and the red error screen's text (if any)
are the most useful things to send back.

## Making your floor plan

On the first screen tap **Set up my house** (or **Edit floor plans** once you
have one), pick a floor (Upper, Main or Basement) and choose how to start.
**Feet and inches** or **Metres** is at the top of that list; the app starts
with the one your phone's region uses.

### Draw it on a grid (no picture needed)

1. Type the floor's outside width and depth and tap **Start drawing**. A
   rough size is fine: you can change it on the **Size** step any time, and
   the rooms stay where they are.
2. Measure each room with a tape measure as you go. Wall-to-wall inside
   sizes are fine; HomeRadar doesn't draw wall thickness.

### Trace a picture

1. **Photos** or **Files**: PNG, JPEG, HEIC or WebP. Large images are
   shrunk to 3000 px on the long side. For a PDF, take a screenshot of the
   page and use that. A photo of a paper plan works if it's taken straight
   on.
2. **Set the scale**: drag the two pins to the ends of a wall you know, type
   its length, and tap **Set scale**. The app shows the floor's total size so
   you can sanity-check it. The longest wall you know gives the best result.

### Rooms

- **Rectangle**: drag from one corner of the room to the opposite one.
- **Any shape**: tap each corner in turn, then tap the first corner again
  (or **Finish shape**). **Undo corner** takes back the last one.
- **Select and edit**: tap a room, then drag its corners, tap **+** in the
  middle of a wall to add a corner, drag inside the room to move it, or type
  its width and depth. You can also rename it, link it to a Home Assistant
  area, or delete it here.
- Corners stick to the grid (every 6 in, or 10 cm), to walls and to other
  rooms' corners, and line up with corners nearby. Zoom in for fine work:
  pinch, or use the **+** and **−** buttons.
- Give each room the name of its Home Assistant area and people show up in
  it automatically. Rooms whose walls touch count as connected; the
  simulator walks people through those gaps.

### Placing radars

Once the floor has rooms, tap **Next: place the radars**, or **Place on
plan** next to a radar on the Sensors tab. This needs the bridge, because the
list of radars comes from it.

1. Pick a radar from the list, then tap where it is on the plan. It sticks to
   the nearest wall and turns to face into the room.
2. Drag it along the wall to move it. To turn it, drag the round handle in
   front of it, or tap **−15°** / **+15°**. **Face into the room** straightens
   it again.
3. The light cone is what an LD2450 covers: 6 m (about 20 ft) and 120°.
   Its live readings appear as yellow circles.
4. **Check left and right.** Stand a few feet to one side of the radar's
   centre line. Your yellow circle should be on the same side on the plan.
   If it's mirrored, tap **Left and right: normal** to swap it.
5. **Done, show the map**: the map shows the same yellow circles.

The plan is kept on your phones and on the bridge, nowhere else. See
[`docs/PRIVACY.md`](docs/PRIVACY.md).

### Sharing between phones

Every paired phone shows the same plan. Changes go to the bridge as you make
them, and the plan list says **Shared with (your bridge). Saved by Phone 1…**
once the bridge has them. Away from home the plan list says **Not
connected**: keep editing, and the changes are shared when the phone is back
on your Wi-Fi. If another phone changed the plan in the meantime, the app
asks which one everyone should use, and the other is replaced on every phone.

To start over, the bridge's setup page has **Clear shared plan**. It removes
only the bridge's copy: phones keep theirs, and the next phone to connect
shares its plan again.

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
uses the phone's IRK): see [guide step 9](#9-your-iphones-bluetooth-key).
If your Area sensor keeps going to "unknown", check Bermuda's documentation
on iOS devices.

### Radars (ESPHome + HLK-LD2450)

A box running the HomeRadar room program (guide step 5) has one sensor per
target, **Target 1 XY** to **Target 3 XY**, reading `x,y` in millimetres
relative to the radar (x is minus to the left, plus to the right; y is the
distance away), or `NA` when nobody's there. Radars with your own ESPHome
YAML instead have two sensors per target, **Target 1 X** and **Target 1 Y**
(under the `ld2450` sensor platform: `target_1:` with `x:` and `y:`), where
`0` for both means "no target". Either works; if a radar has both, HomeRadar
uses the XY ones.

1. Go to **Settings → Devices & services → ESPHome**, open the device (e.g.
   "kitchen-radar") and look for **Target 1 XY** (or **Target 1 X**).
2. Or in **Developer tools → States** filter by `target_1_xy` (or
   `target_1_x`).

Entity ids look like `sensor.kitchen_radar_target_1_xy` (or
`sensor.kitchen_radar_target_1_x`). HomeRadar only needs the part before
`_target`: `sensor.kitchen_radar`. The bridge finds radars by this naming on
its own, and names each one after its ESPHome device. Give the device an
area in Home Assistant and the Sensors tab shows it. A room box's health
sensors are named the same way: `binary_sensor.kitchen_radar_radar_link`,
`sensor.kitchen_radar_radar_firmware`, `sensor.kitchen_radar_wifi_signal`,
`sensor.kitchen_radar_bluetooth_heard` and
`switch.kitchen_radar_radar_bluetooth`.

### List them all at once

Paste this into **Developer tools → Template**:

```jinja
Phones:
{{ states.sensor | selectattr('entity_id', 'search', '_area$') | map(attribute='entity_id') | list }}
Radars:
{{ states.sensor | selectattr('entity_id', 'search', '_target_1_xy?$') | map(attribute='entity_id') | map('regex_replace', '_target_1_xy?$', '') | unique | list }}
```

Your areas (to link rooms to) are under **Settings → Areas, labels & zones**.

## The bridge and the HomeRadar app for Home Assistant

The bridge is the only part that holds Home Assistant access. The app never
gets a token; it only gets what the bridge sends it.

- **On your computer** (`pnpm bridge`): the setup page is
  http://localhost:8099, and http://localhost:8099/health returns JSON. Phones
  connect to `ws://<your Mac's address>:8099/ws`. The bridge keeps its people
  and paired phones in `apps/bridge/data/bridge.json`, the shared floor plan
  in `apps/bridge/data/plan.json`, its pictures in `apps/bridge/data/plans/`
  and the activity history in `apps/bridge/data/history/`, one file per day
  (all git-ignored, readable only by you). History is kept for as long as
  the plan says (24 hours on Free, 30 days on Plus, 90 on Pro, see
  [Subscriptions](#subscriptions-plus-and-pro)); `HISTORY_DAYS` in `.env`
  (1 to 365) can only make that shorter.
- **In Home Assistant** (not tested on a real one yet, see below): install
  the HomeRadar app from this repository's `homeradar-release` branch, as in
  [step 11 of the guide](#11-install-homeradar-in-home-assistant). It uses
  the Supervisor's access, so no token is needed, and its setup page is the
  **HomeRadar** panel in the sidebar. See
  [`apps/bridge/addon/DOCS.md`](apps/bridge/addon/DOCS.md). To publish a new
  version: raise `version` in `apps/bridge/addon/config.yaml` (and in
  `apps/bridge/package.json` and `BRIDGE_VERSION` in
  `apps/bridge/src/server.ts`; a test checks they match), commit, then run
  `pnpm release:pi`. It builds the app (`pnpm addon`), commits the release
  on a local `homeradar-release` branch, and pushes it only with
  `pnpm release:pi --push`. Until you push, running it again rebuilds that
  release; a version already pushed is refused.

Security, in short:
- Phones must be paired. A pairing code holds a key made for one phone, works
  for 15 minutes, and can be revoked on the setup page.
- The bridge and phone prove to each other that they hold the key, then
  encrypt every message (XChaCha20-Poly1305). Someone else on your Wi-Fi
  can't read positions or pretend to be your bridge.
- The setup page only opens on the computer running the bridge (or through
  Home Assistant's sidebar for the app).
- Don't forward port 8099 on your router. For away from home, use
  [remote access](#away-from-home-remote-access), which keeps everything
  encrypted between your phone and the bridge.
- Wall screens get their own keys and can only look: they can't change the
  plan, upload pictures or delete history.

The bridge also announces itself on your network with Bonjour
(`_homeradar._tcp`), which the store and development builds use to find it
(milestone 7). Pairing codes also carry the bridge's address (its IP and its
`.local` name, tried in turn).

## What is simulated

- **Try demo** is entirely simulated, as before. Its activity history is
  made up for the past 30 days and recorded from the simulation for today,
  on the phone, and forgotten when you leave the demo.
- **My house before pairing**: your plan is real, Juan walking around it is
  not. The Activity tab stays empty until you pair: history only comes from
  the bridge.
- **My house once paired**: nothing is simulated. Dots come from your
  phones' Bermuda rooms and your radars' readings, combined on the bridge
  once the plan has rooms (and radars) on it. Someone in a room without a
  radar is drawn at the room's centre, because Bermuda only knows the room.

## What was tested, and what wasn't

Tested here (Linux, headless Chromium at phone, tablet and computer sizes).
Milestone 9 first:
- 399 automated tests: 281 for the core, 94 for the bridge, 15 for the
  relay (`pnpm test`) and 9 for the release script (`pnpm test:scripts`);
  typecheck clean. New: reading `x,y`, `NA`, `0,0`, `unknown` and
  `unavailable`; finding radars with XY sensors, X and Y sensors, or both
  (XY wins, a reading counted once); every Room sensors rule and message;
  readings per second through the pretend Home Assistant (a resent snapshot
  isn't counted); the app, package and bridge versions agreeing; and the
  release script against a local bare repository (first release, the same
  version refused once pushed, a second version, `--push`, publishing a
  release made without `--push`, carrying on from the remote's branch, refusing with uncommitted changes or no built app, and
  never touching your working tree).
- The setup page's **Room sensors** card in a browser, with the pretend Home
  Assistant playing five room boxes: the living room at 4.8 readings/s
  while the pretend person and the dog moved there, the kitchen "last saw someone 1 min
  ago", the office (its own YAML) with no Wi-Fi or Bluetooth details, the
  loft's "⚠ no area" and the bedroom's old-firmware and radar-Bluetooth
  warnings.
- `esphome config` (ESPHome 2026.12.3) on a room file that includes the room
  program from this folder: valid, no warnings. Again after the switch to
  the DevKitC (`board: esp32dev`), and with a room file's `board:` line
  replacing the room program's old D1 Mini default: the line wins.
- `pnpm release:pi` once on this repository, without `--push`: a local
  `homeradar-release` branch with just the app and the room program.

Not tested in milestone 9 (no Pi, radar, ESP32 or iPhone here):
- **Building the room program** (`esphome compile`): blocked in this
  container, which may not download ESP-IDF from `dl.espressif.com`. Your
  Pi's ESPHome Builder downloads it on the first build.
- **Building the app's image**: no Docker here. Home Assistant builds it on
  the Pi when you install the app; tell me if that fails.
- Home Assistant OS on the Pi, and the Home Assistant Installer app.
- Adding the repository and installing HomeRadar in a real Home Assistant
  (and the `my.home-assistant.io` link in step 11).
- Installing the room program over the Pi's USB, the wiring and the pins.
- A real radar's `x,y` readings and how often they arrive (about 4 a second
  per person is what the program asks for).
- The Bluetooth Heard count.
- Your iPhone's key from Keychain Access, Private BLE Device, and Bermuda
  following an iPhone (iPhones can go quiet when locked).
- The recorder exclusion in step 8 actually keeping the readings out.
- Whether Wi-Fi and Bluetooth together on one ESP32 stay reliable.

Milestone 8:
- 334 automated tests: 254 for the core, 65 for the bridge and 15 for the
  relay (`pnpm test`); typecheck clean in all four packages. New: account IDs (checked against an independent
  SHA-256), plan states from bought to ended to trimmed, the 7- and 30-day
  waits, a plan that disappears getting its 7 days, RevenueCat answers
  (Pro beats Plus, grace periods, lifetime, unknown entitlements), the
  bridge keeping and showing history by plan (on disk too), reports from
  phones (and not from screens or for another account), and the shared
  relay against a pretend RevenueCat: refused on Free, let in after a
  purchase, the plan passed to the bridge, re-checked, closed when it ends,
  and still working on a stored answer when RevenueCat is down.
- End to end in a browser with the pretend Home Assistant, the bridge, the
  shared relay (Node twin) and a pretend RevenueCat: 28 checks, all
  passing. Setup page: Free with the account ID, the shared relay offered,
  **waiting for a plan** on Free. App: **Plan: Free** on the start screen,
  the Plans screen (web: "sold in the iPhone and Android app"), the Activity
  tab back to yesterday only with its Free note and **See plans**. After a
  pretend purchase: the relay let the bridge in and passed on Plus; setup
  page, start screen, Plans and Activity (30 days) all followed. When the
  plan ended: **Plus ended** with the deletion date in the app and on the
  setup page, remote access closed. No page errors.
- The Subscribe screen itself, with a pretend store swapped in for the web
  build (then removed): prices, periods, the free-trial line, the renewal
  terms, buying Pro, the phone telling the bridge (**Plan: Pro (from a
  phone)** in its log, Pro on the setup page), **Your plan** on Pro and
  **Switch to Plus** on Plus. 8 of 9 checks passed; the 9th was the check's
  own text match (it also counted the "Your plan: Pro" heading), and the
  screenshot shows the right thing.
- `wrangler deploy --dry-run` bundles the relay with the plan checks.

Not tested in milestone 8 (no store accounts or native build here):
- Any real purchase, restore, upgrade, renewal or refund; RevenueCat's
  dashboard, its real REST answers, and the SDK's real requests (that it
  sends no device identifiers was set in code, from its documentation, not
  watched on the wire).
- The app's RevenueCat code on a phone at all: it typechecks against
  `react-native-purchases` 12.4.0, but no native build was made.
- The shared relay on Cloudflare: the secret, Durable Object alarms (the
  Node twin uses a timer instead) and RevenueCat from Cloudflare's network.
- App Review accepting the plans without a bridge (see the reviewer notes in
  [Store listings](#3-store-listings)).

Milestone 7:
- 300 automated tests: 237 for the core, 54 for the bridge and 9 for the
  relay (`pnpm test`). New: the pairing codes (both sides get the same one,
  and swapping any key or number changes it), the bridge's commitment
  check, sealed details refused when changed or sealed with another key,
  strict message parsing, cleaning the name a phone gives itself, pairing by
  approval end to end against the bridge (approve, decline, a flood of
  requests, a bridge whose answer doesn't match its commitment), refusing
  requests through the relay, telling an older bridge from an unreachable
  one, and trying a newly found address straight away.
- End to end in a browser with the pretend Home Assistant and the bridge:
  16 checks, all passing. The setup page shows the bridge's address; the
  app (web build) asked to pair by address, the setup page showed the same
  code, and **Decline** reached the phone; **Cancel** took the request off
  the setup page; a wrong address said so; **Approve** made it **Live**,
  the setup page listed it as "Browser", and it stayed paired after a
  reload; a fourth request was turned away while three waited. No page
  errors. Milestone 6's 26 checks run again with the new pair screen and
  pass.
- The Android half of the discovery module compiled with Kotlin 2.1
  against Android 14's real classes (from Robolectric, since Google's
  Android SDK download is blocked here), with Expo's module functions
  stubbed. Expo's autolinking finds the module for iOS and Android.
- `expo prebuild` for both platforms: the icon sets (light, dark, tinted;
  adaptive with monochrome), the splash image, the iOS Info.plist texts,
  the privacy manifest and the removed Android permissions all land where
  they should. `eas.json` checked with Expo's own parser.
- The icons and the feature graphic, looked at as images at every size.

Milestone 6:
- 286 automated tests then: 227 for the core, 50 for the bridge and 9 for
  the relay. New in milestone 6: relay addresses in pairing links
  (and rejecting bad ones), the relay's rules (a bridge claiming its relay
  id, wrong or missing tokens refused, a second bridge replacing the first,
  phones told when the bridge is offline, the 16-phone limit, envelopes in
  both directions, pings), the bridge's relay client end to end through a
  relay (pairing, live updates and history from "away", phones at home
  learning the relay, turning it off and on, reconnecting after the relay
  drops the bridge), wall screens refused when they try to change things,
  the dashboard served only under `/app/`, choosing between home and the relay
  and moving back home, a wall screen that only takes the bridge's plan, and
  history asked for just after connecting.
- Type checks for all four packages (`pnpm typecheck`).
- The relay in Cloudflare's own runtime (`wrangler dev`, the same `workerd`
  that runs on Cloudflare): offline bridge, ping and pong, messages both
  ways, wrong token refused, bridge dropping, the redirect from `/`, the
  dashboard's files, and security headers.
- End to end, with the pretend Home Assistant, the bridge and the relay all
  running: 26 checks, all passing.
  - The setup page: remote access off at first, on after pasting the
    relay's address, and the bridge connected. **Pair a screen** gave an
    address for home and one for anywhere.
  - An iPad-sized screen at home (1180 × 820): paired from the address, the
    code removed from the address bar, **Live**, both floors fitting without
    scrolling, the right count on Juan's floor, Who's home, and Today's time
    per room (30 s after the bridge started, as soon as the first visit
    counted). Portrait too.
  - A computer-sized screen "away" (the bridge's home address blocked):
    **Live · remote** through the relay. Every message through the relay
    was an encrypted frame; none contained a name, room or entity id. The
    bridge logged it as from the relay, without an address.
  - The phone app in a browser away from home: refused a screen's code,
    paired with a phone code, **Live · remote**.
  - Night dimming at 11:30 PM, a tap brightening it, and dimming again 2
    minutes later.
  - Turning remote access off cut the away screen off with a clear message
    while the screen at home stayed **Live**; turning it back on brought the
    away screen back. The setup page listed both screens.
  - The dashboard refused a phone's code, and **Remove** on the setup page
    cut the iPad off at once with **This screen was removed**. No page
    errors.
  - It caught four bugs, now fixed: Today said it couldn't get the history
    right after connecting, **Pair** did nothing for 1.5 s after a wrong
    code, on a landscape tablet the side panel took the space meant for
    the maps, and the dashboard accepted a phone's code (which would have let
    it change the plan).
- The add-on bundle built by `pnpm addon` serves the dashboard.
- Milestone 5's 18 end-to-end checks, milestone 4's 17 and milestone 3's 31
  run again and pass.

**Not tested** (no Mac, phone, tablet, radar, Home Assistant, Cloudflare,
Expo, Apple or Google account here):
- **Any native build.** No EAS build ran (no Expo account), Xcode never
  compiled the Swift half of the discovery module (Swift needs a Mac), and
  Gradle never built the Android app (Google's Android SDK download is
  blocked here). The first EAS build is the real test; send me the error if
  it fails.
- **Bonjour on a real Wi-Fi**: the app listing your bridge, the Local
  Network question on iPhone, routers that block multicast, and the app
  re-finding the bridge at a new address (tested only with a fake
  connection).
- The icons on real home screens (dark and tinted on iOS 18, Android themed
  icons) and the splash screen on a device.
- App Store Connect, the Play Console, submitting, and whether reviewers
  accept the privacy answers and the demo for review.
- **A real Cloudflare deploy.** This machine has no Cloudflare account and
  its network can't reach Cloudflare, so `pnpm relay:deploy`, picking a
  `workers.dev` subdomain, real `https://` and `wss://` addresses, the free
  plan's limits, and whether the relay really sleeps between messages
  (hibernation) are all untried. The relay only ran locally in Cloudflare's
  runtime.
- **Real tablets.** Safari on an iPad (keeping the screen on, Hide Toolbar,
  Guided Access, opening the QR code with the camera), a Fire tablet's
  browser, Chrome on Android. Keeping the screen on only works on https,
  which the local test didn't have.
- **A phone on mobile data**: how long it takes to notice Wi-Fi is gone and
  switch to the relay, and to switch back home; the app in the background
  away from home; Expo Go away from home (its code comes from your Mac).
- How the browsers here were set up: in this container a browser can only
  open WebSockets to `localhost`, so the bridge's "home address" was
  `localhost`, and "away from home" meant blocking the bridge's port in that
  browser. On your network the home address will be your Mac's or Pi's.
- Editing the plan away from home. It travels over the same encrypted
  connection as everything tested above, but nobody edited a plan through
  the relay here.
- The add-on serving the dashboard from inside Home Assistant OS (port 8099
  on the Pi), and remote access from the add-on.
- A relay running for days: reconnecting after Cloudflare restarts it,
  and the free plan's daily limits with a screen on all day.
- **History from a real day.** Visits were only recorded from the pretend
  Home Assistant's 4-minute loop. How well a real day matches where you
  were depends on Bermuda (flicker between rooms, lag) and is unchecked.
  So is how long your dot takes to change floor after real stairs.
- The bridge running for days: the hourly clean-up of old days in real
  time, and how the Pi's SD card copes with the small writes (a line per
  visit, and a save of the visits going on every minute).
- Days around a clock change. The phone asks for its own local midnight to
  midnight, so such a day is 23 or 25 hours long. The tests here run in UTC,
  which has no clock changes, so that case hasn't been tried.
- The Activity tab on an iPhone: times and dates in your phone's format,
  VoiceOver reading the bars and rows, and scrolling a long day.
- **Real radars and Bermuda.** Fusion is tuned on simulated sensors: how an
  LD2450 really loses someone sitting still, how many seconds Bermuda really
  lags (assumed 4), whether it flickers between rooms, how a real dog
  looks to the radar, and how often ESPHome sends readings (the tests use 4
  per second; a 1 per second limit was simulated, not seen). Expect to tune
  some numbers once your hardware is in.
- Anything with a real finger: drawing, dragging corners and radars, pinch
  zoom, two-finger panning, and whether snapping feels right. The tests use a
  mouse in a browser, which can't pinch.
- The number keyboard for the ft and in boxes.
- The photo and file pickers, saving plans and pictures in the phone's
  storage (iOS and Android), and shrinking large pictures on the phone.
- **Left and right on real LD2450 radars.** They follow the LD2450's
  documented convention as ESPHome reports it, checked only against the
  pretend Home Assistant, which uses the same assumption. That's why there's
  a **Left and right** switch; please check it (see
  [Placing radars](#placing-radars)).
- Your real Home Assistant, scanning the QR code with the camera, the phone
  reaching the bridge over your Wi-Fi, Bonjour, and the Home Assistant
  add-on, including its new `history_days` option (as in milestones 2 to 4).
- How the app feels on an iPhone (gliding dots, VoiceOver reading the
  setting) and a native App Store build.

## Building for the App Store and Google Play

### What you need

- **Apple Developer Program** membership (you're enrolling). It gives you
  App Store Connect and lets builds run on real iPhones.
- A **Google Play Console** developer account. New personal accounts must
  run a closed test with a group of testers for two weeks before the app can
  go to everyone; check Google's current numbers when you sign up.
- Your free **Expo account** (the one Expo Go uses). The free plan includes a
  limited number of cloud builds each month.
- A **bundle ID**: a reverse domain name you control, like
  `com.yourname.homeradar`. It's the same on both stores and can't be
  changed after the first upload. Put it in `apps/mobile/release.json`.

### 1. Set up once

`apps/mobile/release.json` holds the three store settings Expo's build
servers need (they don't see your `.env`): `bundleId`, `easProjectId` and
`expoOwner`. None is secret; it's committed. Steps 1 and 2 of
[A development build](#a-development-build-finds-the-bridge-by-itself) fill
in the last two.

### 2. Build

```
pnpm eas build --profile production --platform all
```

The app's version is `version` in `apps/mobile/app.config.ts` (1.0.0). EAS
counts the build numbers itself (`appVersionSource: remote`) and adds one for
each store build. For iOS it asks you to sign in with your Apple ID and makes
the certificates and App ID. For Android it makes the upload key and keeps
it on your Expo account (`pnpm eas credentials` lets you download a copy).

### 3. Store listings

- **App Store Connect**: create the app with your bundle ID. Screenshots
  aren't made here: take them in the iPhone Simulator (and an iPad, since the
  app runs on iPad).
- **Play Console**: create the app. The icon is
  `apps/mobile/assets/images/play-icon.png` and the feature graphic
  `play-feature-graphic.png` next to it. Phone screenshots, as above.
- **Privacy**: the answers are in
  [`docs/PRIVACY.md`](docs/PRIVACY.md#filling-in-the-store-forms-milestone-8).
  Both stores want a **privacy policy URL**: publish
  [`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md). Once this branch is
  merged, GitHub shows it at
  `https://github.com/wackymallard/portafolio/blob/main/HomeRadar/docs/PRIVACY-POLICY.md`;
  any page you control works too.
- **Notes for the reviewers** (App Store "App Review Information", Play
  "App access"). Reviewers won't have a bridge, so paste something like:
  "HomeRadar shows a live floor plan using the user's own Home Assistant,
  through a HomeRadar Bridge on their home network. To see every feature with
  simulated people and sensors, tap **Try demo** on the first screen: the
  live map, floors, plan editor and Activity tab. No account or sign-in is
  needed."

  Plans need a bridge too (a plan belongs to the bridge), so reviewers can't
  reach the Subscribe buttons without one. Apple accepts a video for features
  that depend on hardware: record the Plans screen and a sandbox purchase on
  your phone, attach it (or a link to it) in App Review Information, and
  add: "Plus and Pro are bought from Plans on the start screen once the app
  is paired with a HomeRadar Bridge; the attached video shows the purchase
  in the sandbox." If Apple still asks to try it, the alternative is a demo
  bridge reachable through the shared relay, with a pairing code in the
  notes; tell me and I'll set that up.

### 4. Encryption (export compliance)

Apple asks whether the app uses encryption. HomeRadar does: standard,
published algorithms (X25519, XChaCha20-Poly1305, HMAC-SHA256, SHA-256 and
HKDF, from the open-source noble libraries) that protect the household's own
data between their phone and their bridge, rather than only the
encryption built into iOS. `app.config.ts` deliberately doesn't answer the
question (`ITSAppUsesNonExemptEncryption`), so App Store Connect asks you at
the first upload. Read Apple's "Complying with encryption export
regulations" and answer for your situation: it's a legal declaration, and I
can't make it for you. Afterwards, set `ios.config.usesNonExemptEncryption`
in `app.config.ts` to your answer so it stops asking.

### 5. Submit

- **iOS**: `pnpm eas submit --platform ios --latest` uploads the last store
  build to App Store Connect, where it shows up in TestFlight and can be
  sent for review. The first time, add the subscriptions to that version
  (**In-App Purchases and Subscriptions** on the version page): Apple
  reviews new subscriptions together with an app version.
- **Android**: Google requires the very first upload to be done by hand.
  Download the `.aab` from the build's page on expo.dev and upload it to
  **Testing → Internal testing** in the Play Console. After that,
  `pnpm eas submit --platform android --latest` sends new builds to the
  internal track as drafts. It needs a Google service account key: follow
  Expo's "Submit to the Google Play Store" guide, and keep the key file out
  of the repository (`.gitignore` already skips `*service-account*.json`,
  keystores and Apple `.p8` keys).

## Subscriptions (Plus and Pro)

Plans are sold by the App Store and Google Play, and RevenueCat keeps track
of them so the app, the shared relay and the bridge can all ask "does this
bridge have Plus or Pro?". You need the Apple Developer Program and a Play
Console account first ([What you need](#what-you-need)). The steps below are
the order that works; the stores' and RevenueCat's screens change now and
then, so follow their current wording where it differs.

How the pieces fit:

```
phone ──buys in──▶ App Store / Google Play ──▶ RevenueCat (filed under the bridge's account ID)
  │                                                 ▲
  └─ tells the bridge (encrypted) ─▶ bridge ◀─ shared relay asks RevenueCat ─┘
```

### 1. The products, in the stores

**App Store Connect** (sign the **Paid Apps** agreement and fill in tax and
banking under **Business** first; purchases don't work without it):

1. Your app → **Subscriptions** → create one subscription group, e.g.
   "HomeRadar plans". Both plans go in the same group, so switching between
   them replaces the old one instead of charging twice.
2. Add a subscription per plan and length, with **product IDs that contain
   the word `plus` or `pro`**, e.g. `homeradar_plus_monthly`,
   `homeradar_plus_yearly`, `homeradar_pro_monthly`, `homeradar_pro_yearly`.
   The app tells Plus from Pro by that word.
3. Rank **Pro above Plus** in the group (level 1 is the highest), so moving
   from Plus to Pro is an upgrade (it starts straight away).
4. Set prices, and an introductory offer (free trial) if you want one. The
   Plans screen shows whatever you set.

**Google Play Console** (Google only lets you create subscriptions after
an app bundle with billing has been uploaded once: upload a store build to
**Internal testing** first, see [Submit](#5-submit); you also need a payments
profile):

1. **Monetize with Play → Products → Subscriptions** → create one per plan,
   e.g. `homeradar_plus` and `homeradar_pro` (again with `plus` or `pro` in
   the ID), each with base plans like `monthly` and `yearly`.
2. Set prices, and a free trial offer if you want one. Activate them.

### 2. RevenueCat

1. Make an account at [revenuecat.com](https://www.revenuecat.com) and a
   project called HomeRadar.
2. Add the **App Store** app (your bundle ID, and the In-App Purchase key
   from App Store Connect → Users and Access → Integrations, a `.p8` file)
   and the **Play Store** app (your package name, and a Google Cloud service
   account's JSON key, following RevenueCat's guide). **Keep both key files
   out of this repository**: `.gitignore` already skips `*.p8` and
   `*service-account*.json`.
3. **Product catalog → Entitlements**: create exactly two, with these
   identifiers: **`plus`** and **`pro`**. Attach the Plus products (from both
   stores) to `plus` and the Pro products to `pro`.
4. **Offerings**: in the offering marked **Current** (usually `default`),
   add one package per product, with identifiers like `plus_monthly`,
   `plus_yearly`, `pro_monthly`, `pro_yearly`. The app lists the current
   offering's packages, Plus first, shortest first.
5. **Project settings → API keys**: copy the **public** app-specific keys
   (`appl_…` for iOS, `goog_…` for Android) into
   `apps/mobile/release.json` as `revenueCat.appleApiKey` and
   `revenueCat.googleApiKey`. They're meant to ship inside the app, so
   committing them is fine. The build refuses a secret `sk_…` key there.
6. Also there, create a **secret** key that works with **REST API v1** (the
   relay calls `GET /v1/subscribers/{id}`). This one is secret: it only goes
   into Cloudflare (next step), never into the app, `.env` or git.
7. **Project settings → Restore behavior**: keep **Transfer to new App User
   ID** (the default). Then **Restore purchases** on a phone paired with a
   new bridge (a new Pi, say) moves the plan to that bridge.

### 3. The shared relay

On your Mac, signed in to Wrangler on your Cloudflare account (as in
[Away from home](#set-it-up-once-on-your-mac)):

```bash
pnpm relay:deploy
```

```bash
cd apps/relay && npx wrangler secret put REVENUECAT_SECRET_KEY
```

The second command asks for the secret key from step 2.6 and stores it in
Cloudflare (encrypted, never shown again). Then make the relay the default
for bridges:

- **The Home Assistant app** for everyone: in `apps/bridge/addon/config.yaml`, add
  `relay_url: https://homeradar-relay.<your-subdomain>.workers.dev` under
  `options:` (the schema already has `relay_url: str?`), raise its
  `version`, and publish it with `pnpm release:pi --push`.
- **A bridge on a computer**: `RELAY_URL=https://…` in `.env`.

To try the relay with RevenueCat on your Mac, put
`REVENUECAT_SECRET_KEY=sk_…` in `apps/relay/.dev.vars` (git-ignored) and run
`pnpm relay:dev`.

Keep the relay's logs off (they are in `wrangler.jsonc`): with logs on, the
IP addresses it sees become data you collect, and the privacy label would
have to say so.

### 4. Try a purchase (sandbox)

Purchases need a development build or a TestFlight / internal testing build;
Expo Go and the web can't buy (the Plans screen says so).

- **iPhone**: on the phone, **Settings → Developer → Sandbox Apple
  Account** (on some iOS versions it's under **Settings → App Store**), sign
  in with a sandbox tester from App Store Connect (**Users
  and Access → Sandbox**). In the sandbox a month lasts a few minutes, so you
  can watch a plan renew, and end (turn off renewal under **Manage
  subscription**).
- **Android**: add your Google account under **Play Console → Settings →
  License testing**, and install the app from the internal testing link.
  Test subscriptions renew every few minutes too.

What should happen is in [What to check](#what-to-check).

### How the bridge decides

- It keeps the plan it last heard about (`plan` in `bridge.json`): from a
  phone that bought, restored, or looked it up (the app looks at most every
  30 minutes while connected, and only if the bridge has or had a plan, or
  that phone bought one), and from the shared relay, which asks RevenueCat
  when the bridge connects and every 6 hours (sooner when a period ends).
- History: Free 1 day, Plus 30, Pro 90. When the period ends without a
  renewal, phones see 24 hours at once and the rest is deleted 7 days
  later. If it was due to renew and nobody has confirmed it, the bridge
  waits up to 30 days for a phone or the relay before deleting.
- `HISTORY_DAYS` / `history_days` caps all of that (for a Pi with a small
  SD card, say).
- The plan can't be faked from outside: only paired phones (not wall
  screens) can report one, only for this bridge's account, and the shared
  relay checks RevenueCat itself. The bridge runs on your users' own
  hardware, though, so someone who edits its code can keep more history on
  their own bridge; what they can't get without paying is the shared relay.

## Troubleshooting

- **Your bridge isn't under "Bridges on your Wi-Fi"**: is the phone on the
  same Wi-Fi as the bridge (not a guest network)? Some routers keep devices
  apart ("AP isolation" or "client isolation"); turn that off or type the
  address. Check the bridge is running and wasn't started with
  `BRIDGE_MDNS=false`. On iPhone, Local Network must be on for HomeRadar. The
  list only exists in a development or store build, not in Expo Go.
- **"This bridge can't pair this way yet"**: the bridge is older than 0.7.0.
  Update it (or the add-on), or use **Use a QR code instead**.
- **"Nobody approved the request in time"**: approve within 3 minutes, on
  the setup page (on the bridge's computer, or HomeRadar in Home Assistant's
  sidebar).
- **"Something on the network changed the pairing messages"**: try again.
  If it keeps happening, pair with the QR code, and look for a device or VPN
  between the phone and the bridge.
- **"Set your own bundle ID in apps/mobile/release.json"**: store builds
  need your own ID; see [What you need](#what-you-need).

- **Expo Go says the project needs a newer or older SDK**: install the Expo Go
  version for SDK 58, or use `pnpm --filter @homeradar/mobile web` in a
  browser.
- **The phone can't reach the dev server**: make sure both are on the same
  Wi-Fi, or try `pnpm --filter @homeradar/mobile start --tunnel` (Expo may
  ask to install its tunnel helper the first time).
- **"Rooms" step is greyed out**: set the scale (traced picture) or the size
  (drawn floor) first. **"Radars"** is greyed out until the floor has a room.
- **"That room is too small"**: rooms must be at least 1 ft 8 in (50 cm) on
  each side. If normal-sized rooms are refused on a traced picture, the scale
  is probably wrong. Set it again from a longer wall.
- **"The room's walls cross each other"**: move the corner back, or delete
  it (select the room, tap the corner, **Delete the selected corner**).
- **The yellow circle is on the wrong side of the room**: tap **Left and
  right** for that radar. If the circles appear behind the wall, the radar is
  facing the wrong way: tap **Face into the room**.
- **The plan list asks which plan to keep**: two phones changed the plan
  while one was away. Pick the one you want; the other is replaced
  everywhere.
- **A "?" where you are, and your dot at a room's centre**: your phone's
  Bermuda room isn't the room the radar sees you in. For a few seconds after
  you walk into a room this is normal (Bermuda is late). If it stays, check
  your Bermuda state on the People tab and that the room is linked to the
  right area. If you left your phone in another room, this is the rule you
  chose: your body is a "?", and you're "phone only" where your phone is.
- **Your dot stays put after you leave**: you're still "Last seen by radar"
  until your phone reports the room you went to.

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
  **Pair with a QR code** again (or pair by approval instead).
- **Someone shows "… · not on your plan"**: their Bermuda area has no room
  with that name. Rename the room, or link it to the area in the plan editor.
- **"Phone sensor not found"**: the person's Bermuda entity doesn't exist
  any more (renamed or removed). Remove the person on the setup page and add
  them again from the list.
- **"Phone not seen"**: Bermuda reports `unknown` or `unavailable`. On
  iPhones this usually means the Private BLE Device setup is missing (see
  "Phones (Bermuda)" above).

Remote access and wall screens:
- **"That isn't a relay address"**: paste the address Wrangler printed,
  starting with `https://` and without anything after `.workers.dev`.
- **"On, but not connected … Can't find the relay"**: the bridge's computer
  has no internet, or the address is mistyped. **"There's no HomeRadar relay
  at that address"**: run `pnpm relay:deploy` again and copy the address it
  prints. **"The relay says this relay ID belongs to another bridge"**: this
  bridge's data was reset, or two bridges share a relay id. Delete the relay
  (`cd apps/relay && npx wrangler delete`), deploy it again, and turn remote
  access off and on.
- **"Your bridge isn't connected to the relay right now"** on a phone or
  screen away from home: the bridge is off, asleep, offline, or remote access
  was turned off. Check the setup page at home.
- **"Can't reach the bridge at home or through the relay"**: this phone or
  screen has no internet, or (for **Away from home: off** on the start
  screen) it hasn't learned the relay yet: open the app at home once.
- **Away from home the phone stays on "Connecting"** in Expo Go: Expo Go
  loads the app from your Mac's dev server; see [Away from
  home](#away-from-home-remote-access).
- **The dashboard says "That code is for a phone"** or the phone app says
  **"That code is for a wall screen"**: use **Pair a screen** for tablets and
  computers, **Pair with bridge** in the app (or **Pair with a QR code** on
  the setup page).
- **The dashboard page is blank or says it wasn't built**: run
  `pnpm dashboard` (for the bridge's address; then restart the bridge) or
  `pnpm relay:deploy` (for the relay's address).
- **The tablet's screen turns off**: the **At home** address can't keep it
  on; set the tablet's own screen timeout, or use the **Anywhere** address.
- **Cloudflare stopped the relay for the day**: a free limit was reached
  (usually a screen away from home showing the map all day). It starts again
  the next day; at home everything keeps working.
