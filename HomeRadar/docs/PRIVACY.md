# Privacy: data inventory

Every piece of data HomeRadar handles, where it lives, and whether it leaves
the house. Use this to fill in Apple's App Privacy details ("privacy label")
in App Store Connect. Update it whenever a feature adds data.

**Default: nothing leaves your home network.** No accounts, no analytics, no
crash reporting, no ads, no tracking. The app talks only to your own bridge,
and the bridge talks only to your Home Assistant and your own devices.

**Remote access (milestone 6) is off until you turn it on.** When it's on,
the bridge connects out to a relay you run on your own free Cloudflare
account, and phones and wall screens away from home reach the bridge through
it. Everything they exchange is encrypted between the phone (or screen) and
the bridge before it reaches the relay, so the relay passes along messages it
can't read. What it can see is listed [below](#what-the-relay-can-see).

## What the app and bridge handle

| Data | Where it is stored | Leaves the home network? | Since |
| --- | --- | --- | --- |
| Floor plan pictures you upload (re-encoded, see Photos below) | Phone: the app's documents folder (`homeradar/images`, named by fingerprint). Bridge: `plans/` next to `plan.json`, sent to each paired phone that doesn't have it yet. | No | M1 (bridge: M3) |
| The floor plan: floor sizes, room outlines and names, plan scale, which Home Assistant area each room is linked to, and where each radar is | Phone (`plan.json`) and bridge (`plan.json`, file mode 0600), sent to every paired phone | No | M1 (links: M2, bridge and radars: M3) |
| Who saved the plan last and when: the phone's label ("Phone 1") and a time, plus a version number | Bridge (`plan.json`), shown on paired phones and the setup page | No | M3 |
| Which bridge version of the plan this phone has, and whether it has unshared changes | Phone (`plan.json`) | No | M3 |
| Home Assistant area names and ids, from the last time the bridge was reached | Phone (`plan.json`), so rooms keep their area when the plan is edited away from home. Deleted when you tap **Forget bridge**. | No | M3 |
| Plan colour setting (dark / original) and units (feet and inches / metres) | Phone (`plan.json`). The units default comes from the phone's region setting, read on the phone. | No | M1 (units: M3) |
| Whether to show or hide dots without a phone ("Person or pet") | Phone (`plan.json`) | No | M4 |
| People: name, colour, and their phone's Bermuda entity id (e.g. `sensor.juan_phone_area`) | Bridge (`bridge.json`, entered on its setup page). Sent to paired phones, kept in memory there. Before pairing, the simulated house uses a built-in "Juan". | No | M2 |
| Home Assistant area names and ids | Read live from Home Assistant by the bridge; sent to paired phones (kept there, see above) | No | M2 |
| Each person's raw Bermuda state (the area name it reports) and when it changed | Read live by the bridge; sent to paired phones; memory only | No | M2 |
| Live positions of household members: room, x/y on the plan, walking or still, and where the radar last saw someone sitting still | Worked out on the bridge from their phone's room and the radar readings (sensor fusion), sent to paired phones as dots; memory only on both. Positions are never written to disk; only which room someone was in goes into the activity history (below). | No | M1 (simulated), M2 (rooms), M4 (fused on the bridge) |
| Positions of anyone else the radars see (visitors, someone without their phone, pets): x/y on the plan, walking or still, with no name or identity, just a numbered "Person or pet" dot | Bridge memory, sent to paired phones. **Hide** on the People tab only stops that phone drawing them: the bridge still works them out (it must, so they can't take a household member's name) and still sends them, because each phone chooses for itself. | No | M4 |
| Radar names, entity ids and raw targets (x/y in mm) | Read live by the bridge; sent to paired phones; memory only | No | M2 |
| Activity history: room visits of household members (people with a phone on the bridge). Each visit is the person's id, the room's or Home Assistant area's id and name, and when they walked in and out. No positions, no visitors or pets, nothing shorter than 30 s. | Bridge only: one file per day in `history/` next to `bridge.json` (`history/YYYY-MM-DD.jsonl`, folder mode 0700, files 0600), plus `history/ongoing.json` for visits still going on. Deleted after 30 days (`HISTORY_DAYS` / the add-on's `history_days`, 1–365). Sent to a paired phone only when it opens the Activity tab, one day at a time; the phone keeps it in memory while the tab shows it and never saves it. Deleted for everyone with **Delete activity history** (Activity tab or the setup page); removing a person deletes theirs. | No | M5 |
| The demo's activity history | Made up on the phone for the past 30 days and recorded from the simulation for today; memory only, gone when you leave the demo | No | M5 |
| Wall screens (tablets and computers showing the dashboard): the same pairing as a phone, marked as a screen, plus the bridge's addresses and relay | Browser storage on that tablet or computer (`localStorage` for the dashboard's address), because a browser has no Keychain. Anyone who can use that browser can see the map: remove the screen on the setup page if a tablet goes missing. Bridge: `bridge.json` as "Screen 1", "Screen 2". Screens can't change the plan, upload pictures or delete history. | No | M6 |
| Pairing: bridge id and name, this phone's id and key | Phone: iOS Keychain / Android Keystore via expo-secure-store, marked "this device only" so a backup can't restore it onto another phone, and left out of Android backups (web build for testing: browser storage). Bridge: `bridge.json`, file mode 0600 (`/data` in the add-on). | No | M2 |
| Paired phones on the bridge: label ("Phone 1"), created, paired and last-seen times | Bridge (`bridge.json`) | No | M2 |
| Bridge address on your network (IP and `.local` name) | Phone, inside the pairing | No | M2 |
| Phone's IP address | Printed in the bridge's log when a phone pairs at home; not stored. A phone or screen pairing through the relay is logged as "from the relay", without an address. | No | M2 |
| A phone asking to pair (milestone 7): its address on your Wi-Fi, a generic name (iPhone, iPad, Android phone or Browser, never the device's own name), a one-time public key and the six-digit code | Bridge memory while the request waits (3 minutes at most), shown on the setup page; the address is also printed in the bridge's log. On **Approve**, the generic name becomes the phone's label ("iPhone", "iPhone 2") in `bridge.json`. **Decline**, **Cancel** or 3 minutes forgets the request. Requests through the relay are refused. | No | M7 |
| Bridges found on the Wi-Fi with Bonjour: their name, random bridge id and address | Phone memory while the pair screen is open, or while the app looks for your paired bridge because it can't reach it at its saved address. If it finds your bridge at a new address, that address is added to the saved pairing. | No | M7 |
| Remote access settings: the relay's address (e.g. `https://homeradar-relay.you.workers.dev`), a random relay id, and a random secret token the bridge uses to claim that id | Bridge: `bridge.json` (mode 0600). Phones and screens get the address and relay id (not the token) inside their pairing, and from the bridge when they connect at home. **Turn off** on the setup page stops using them but keeps them, so turning it back on works without pairing again. | The relay id is part of the address phones connect to. The relay keeps a SHA-256 hash of the token (not the token) in its storage on your Cloudflare account, so no one else can take over your relay id. | M6 |
| Everything a phone or screen gets from the bridge while away from home: positions, people, the plan and its pictures, today's activity | Passes through the relay as encrypted frames, held in the relay's memory only while it's passed on. HomeRadar's relay code stores nothing else. | **Yes, encrypted** (only while remote access is on and a phone or screen is away from home), through your own Cloudflare Worker. The relay can't decrypt it: the keys are only on the phone or screen and the bridge. | M6 |
| Home Assistant access | Inside the add-on only, from the Supervisor. On a computer: `HA_TOKEN` in `.env`. **Never on the phone, never sent to it.** | No | M2 |

### How it travels

- Phone ↔ bridge: WebSocket on your local network. The pairing code gives
  each phone its own random 256-bit key. Each connection starts with a
  challenge-response (HMAC-SHA256) that proves both sides hold the key, then
  every message is encrypted and authenticated with XChaCha20-Poly1305 under
  a fresh session key. The connection is plain `ws://` underneath, which is
  why the app allows local-network cleartext (iOS `NSAllowsLocalNetworking`,
  Android `usesCleartextTraffic`).
- The floor plan and its pictures go the same way, inside the encrypted
  connection: a phone sends its changes to the bridge, and the bridge sends
  them to the other paired phones. Pictures travel in 64 KB pieces and are
  checked against their SHA-256 fingerprint on arrival.
- Bridge ↔ Home Assistant: Home Assistant's WebSocket API with the token,
  over your network (or inside the Supervisor for the add-on).
- The bridge announces itself on the local network with Bonjour
  (`_homeradar._tcp`), which shows its name, a random bridge id and that it
  can pair by approval to devices on the same network. Turn it off with
  `BRIDGE_MDNS=false` (then type the bridge's address in the app instead).
- The App Store and Google Play builds (milestone 7) look for that
  announcement on the Wi-Fi when you pair, and when your bridge can't be
  reached at its saved address. Bonjour is multicast on your own network;
  nothing goes to the internet. To learn the bridge's address, iOS opens a
  connection to it and closes it straight away.
- **Pairing by approval** (milestone 7): the phone and the bridge make
  one-time keys (X25519), each commits to a random number before seeing the
  other's, and both show a six-digit code worked out from all of it. You
  compare the codes and tap **Approve** on the setup page, which only opens on
  the bridge's own computer or in Home Assistant. Only then does the bridge
  send the phone its pairing, encrypted (XChaCha20-Poly1305) under a key only
  that phone can work out. Someone else on the Wi-Fi can ask to pair, but
  can't get in unless you approve their request, and can't take over yours
  without the codes differing. The details are in
  [`PROTOCOL.md`](PROTOCOL.md#8-pairing-by-approval-milestone-7).
- The bridge's setup page only answers the computer it runs on (or Home
  Assistant's ingress for the add-on).
- Wall screens at home load the dashboard from the bridge
  (`http://<bridge>:8099/app/dashboard`) and talk to it like a phone.
- **With remote access on**: the bridge keeps one outgoing `wss://`
  connection to your relay (a Cloudflare Worker with a Durable Object, both on
  your account). Phones and screens away from home connect to the same relay
  over `wss://`. The relay pairs them up and forwards each message unchanged;
  the messages are the same encrypted frames as at home, so TLS to Cloudflare
  is a second layer, not the one that protects your data. Phones try the
  bridge at home first and use the relay only when that fails, and switch
  back once they're home.
- The "Anywhere" dashboard address loads the dashboard's code from your relay
  too. That code comes from your Cloudflare account, so protect the account
  (use two-factor login): someone who took it over could change the code the
  dashboard runs.
- The pairing key in a screen's dashboard address sits after `#`, which
  browsers never send to a server, and the dashboard removes it from the
  address bar once it has read it.

### What the relay can see

Even though it can't read messages, the relay (and so Cloudflare) handles:

- The IP addresses of the bridge and of phones and screens away from home,
  when each one connects and for how long, and how many messages pass and how
  big they are.
- The bridge id and the phone's or screen's id, which are random and sent
  unencrypted at the start of each connection (the same as on your Wi-Fi).
- Your relay id, which is in the address.

HomeRadar's relay code doesn't record any of this: it logs nothing, and
Workers logs, Logpush and Wrangler's usage reports are switched off in
`apps/relay/wrangler.jsonc`. Cloudflare's own handling of requests to your
account is covered by Cloudflare's privacy policy, not by HomeRadar.

### Photos

The photo picker only gives the app the single image you choose (on iOS it
uses the system picker, which needs no library-wide permission). On import the
image is re-encoded as PNG (or JPEG, if the PNG would be over 4 MB), which
removes photo metadata such as GPS location. Only the re-encoded copy is kept
and shared with the bridge.

### Permissions the app asks for

| Permission | Why | Since |
| --- | --- | --- |
| Photo library (`NSPhotoLibraryUsageDescription`) | Choosing a floor plan picture | M1 |
| Local network (`NSLocalNetworkUsageDescription`) and Bonjour (`_homeradar._tcp`) | Finding and talking to your bridge. From milestone 7 the store builds also browse for `_homeradar._tcp` (Android: network service discovery, which needs no extra permission). | M2 (string present from M1; browsing M7) |
| Camera (`NSCameraUsageDescription`) | Scanning the pairing QR code, only if you choose **Use a QR code instead** (milestone 7). Frames are read on the device for the code and never saved or sent. | M2 |

Microphone access is switched off (removed from the app on both platforms).
Face ID is not used: the pairing key is protected by the Keychain without it.
The Android build also removes three permissions that libraries would
otherwise add: drawing over other apps (`SYSTEM_ALERT_WINDOW`) and reading or
writing shared storage (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`).
What's left in the app's own manifest is the camera, the internet (which is
how it reaches your bridge on the Wi-Fi) and vibration. Libraries can still
add to the final list when the build merges manifests, which couldn't be run
here: check it in the Play Console (App bundle explorer → Permissions) after
the first upload. Development builds put drawing over other apps back on
purpose, for Expo's developer menu; store builds don't have it.

## Filling in the store forms (milestone 7)

These are the answers for the app as it is at milestone 7, before
subscriptions. Milestone 8 changes them: see [What will change the
label](#what-will-change-the-label).

### App Store Connect: App Privacy

1. **App Privacy → Get Started.** "Do you or your third-party partners
   collect data from this app?" → **No, we do not collect data from this
   app.**
2. **Privacy Policy URL**: required for every app. Use the page in
   [`PRIVACY-POLICY.md`](PRIVACY-POLICY.md) (see the README's
   [store section](../README.md#building-for-the-app-store-and-google-play)
   for where to publish it).
3. The label then reads **Data Not Collected**. Why that's accurate is
   below.

The iOS build also contains a privacy manifest (`PrivacyInfo.xcprivacy`,
from `app.config.ts`) that says the same: no tracking, no tracking domains,
no collected data types. The Expo libraries add their own entries for the
system APIs they use (for example the time since boot, and user defaults).

### Google Play Console: Data safety

1. "Does your app collect or share any of the required user data types?" →
   **No.** Google counts data as collected when the app sends it off the
   device to you or someone else; HomeRadar's data only goes to the user's own
   bridge (and, away from home, through a relay that can't read it, see
   below). Google also lists data sent with end-to-end encryption as
   something that doesn't count. Check the form's current wording when you
   fill it in: if it has changed, the [inventory above](#what-the-app-and-bridge-handle)
   has every item to choose from.
2. With "No", the form skips the data types. It still needs the **privacy
   policy URL** (the same page as for Apple).
3. The form shows "No data collected" and "No data shared with third
   parties".

Elsewhere in the Play Console (not part of Data safety): **Ads** → No ads.
**App access** → some features need a HomeRadar bridge, so say so and point
reviewers to **Try demo** (the README has text to paste).

## Apple privacy label: why "Data Not Collected"

**Data Not Collected.** Apple counts data as collected when it is sent off the
device in a way that you (the developer) or a third party can access. Floor
plans, people, positions and sensor readings only travel between the phone
and the user's own bridge on their own network, encrypted, so none of it is
collected. This stays true in milestone 3: the plan and its pictures are
shared with the bridge and other paired phones, which are all the user's own.
It also stays true in milestone 4: fusion runs on the bridge, and the dots
(including unknown people's) only go to paired phones on the home network.
And in milestone 5: the activity history is kept on the bridge in the house
and only goes to paired phones, which don't store it.

Milestone 6 (remote access) should keep it "Data Not Collected", because:
the relay runs on the user's own Cloudflare account, not the developer's;
it only forwards messages that are encrypted between the user's phone and
their bridge, which neither the developer nor Cloudflare can read; and it
keeps nothing beyond passing them on. Check this against Apple's wording
when you fill in the label. If HomeRadar ever offers a relay run by the
developer for everyone, the label needs another look (see below).

Milestone 7 keeps it: finding the bridge with Bonjour and pairing by
approval only happen on the home network, between the phone and the bridge.

## What will change the label

| Future feature | Likely label entries | Notes |
| --- | --- | --- |
| Subscriptions through RevenueCat | Purchases (purchase history); Identifiers (user ID); possibly Usage data | Check RevenueCat's own guidance for the SDK version used. Linked to the user, not used for tracking. |
| A relay run by the developer for all users (instead of each user's own) | Possibly none for the encrypted content; check whether IP addresses and connection times kept in logs count as Identifiers or Usage data | Milestone 6's relay is the user's own. A shared one would be operated by the developer, so whatever it or its host logs would be the developer's collection. |
| Crash reporting, if ever added | Diagnostics (crash data) | Off by default; opt-in only. |

## Developer tools (not the app)

Turborepo and Expo CLI send anonymous usage statistics from the developer's
computer by default. That is about the tools, not the app or its users, and
doesn't affect the privacy label. The repository's `pnpm build`, `test`,
`typecheck` and `dev` scripts turn Turborepo's off, the dashboard build turns
Expo's off, and Wrangler (which deploys the relay) has its usage reports
turned off in `wrangler.jsonc`. The README shows how to turn them off for
good. (The Next.js placeholder, the third tool that reported usage, was
removed in milestone 6.)

Deploying the relay (`pnpm relay:deploy`) talks to Cloudflare on purpose: it
uploads the relay and the dashboard to your account.
