# Privacy: data inventory

Every piece of data HomeRadar handles, where it lives, and whether it leaves
the house. Use this to fill in Apple's App Privacy details ("privacy label")
in App Store Connect. Update it whenever a feature adds data.

**Default: nothing leaves your home network.** No accounts, no analytics, no
crash reporting, no ads, no tracking. The app talks only to your own bridge,
and the bridge talks only to your Home Assistant and your own devices.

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
| Pairing: bridge id and name, this phone's id and key | Phone: iOS Keychain / Android Keystore via expo-secure-store, marked "this device only" so a backup can't restore it onto another phone, and left out of Android backups (web build for testing: browser storage). Bridge: `bridge.json`, file mode 0600 (`/data` in the add-on). | No | M2 |
| Paired phones on the bridge: label ("Phone 1"), created, paired and last-seen times | Bridge (`bridge.json`) | No | M2 |
| Bridge address on your network (IP and `.local` name) | Phone, inside the pairing | No | M2 |
| Phone's IP address | Printed in the bridge's log when a phone pairs; not stored | No | M2 |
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
  (`_homeradar._tcp`), which shows its name and a random bridge id to devices
  on the same network. Turn it off with `BRIDGE_MDNS=false`.
- The bridge's setup page only answers the computer it runs on (or Home
  Assistant's ingress for the add-on).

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
| Local network (`NSLocalNetworkUsageDescription`) and Bonjour (`_homeradar._tcp`) | Finding and talking to your bridge | M2 (string present from M1) |
| Camera (`NSCameraUsageDescription`) | Scanning the pairing QR code. Frames are read on the device for the code and never saved or sent. | M2 |

Microphone access is switched off (removed from the app on both platforms).
Face ID is not used: the pairing key is protected by the Keychain without it.

## Apple privacy label today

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

`app.config.ts` also ships an iOS privacy manifest that declares no tracking
and no collected data types. The Expo libraries include their own manifests
for the system APIs they use.

## What will change the label

| Future feature | Likely label entries | Notes |
| --- | --- | --- |
| Subscriptions through RevenueCat | Purchases (purchase history); Identifiers (user ID); possibly Usage data | Check RevenueCat's own guidance for the SDK version used. Linked to the user, not used for tracking. |
| Remote access through a relay | To be assessed | Aim for end-to-end encryption between phone and bridge, so the relay cannot read positions or plans. |
| Crash reporting, if ever added | Diagnostics (crash data) | Off by default; opt-in only. |

## Developer tools (not the app)

Turborepo, Expo CLI and Next.js send anonymous usage statistics from the
developer's computer by default. That is about the tools, not the app or its
users, and doesn't affect the privacy label. The README shows how to turn it
off.
