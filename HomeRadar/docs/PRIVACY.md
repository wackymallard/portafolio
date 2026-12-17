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
| Floor plan images you upload | On the phone, in the app's documents folder. From milestone 3, also on your bridge so every device shares it. | No | M1 |
| Room outlines, names, plan scale, and which Home Assistant area each room is linked to | Same as above (`plan.json`) | No | M1 (links: M2) |
| Plan colour setting (dark / original) | Phone | No | M1 |
| People: name, colour, and their phone's Bermuda entity id (e.g. `sensor.juan_phone_area`) | Bridge (`bridge.json`, entered on its setup page). Sent to paired phones, kept in memory there. Before pairing, the simulated house uses a built-in "Juan". | No | M2 |
| Home Assistant area names and ids | Read live from Home Assistant by the bridge; sent to paired phones; memory only | No | M2 |
| Each person's raw Bermuda state (the area name it reports) and when it changed | Read live by the bridge; sent to paired phones; memory only | No | M2 |
| Live positions: room, x/y on the plan, walking or still | Worked out on the phone from what the bridge sends (on the bridge from milestone 4); memory only | No | M1 (simulated), M2 (real) |
| Radar names, entity ids and raw targets (x/y in mm) | Read live by the bridge; sent to paired phones; memory only | No | M2 |
| Activity history (room visits over time) | Bridge only, SQLite in the add-on's `/data` folder | No | M5 |
| Radar sensor placement (position, rotation) | Bridge, phone | No | M3 |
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
image is re-encoded as PNG, which removes photo metadata such as GPS location.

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
collected. This stays true in milestone 2.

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
