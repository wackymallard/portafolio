# Privacy: data inventory

Every piece of data HomeRadar handles, where it lives, and whether it leaves
the house. Use this to fill in Apple's App Privacy details ("privacy label")
in App Store Connect. Update it whenever a feature adds data.

**Default: nothing leaves your home network.** No accounts, no analytics, no
crash reporting, no ads, no tracking. On Free, with remote access off, the app
talks only to your own bridge, and the bridge talks only to your Home
Assistant and your own devices.

**Remote access (milestone 6) is off until you turn it on.** When it's on,
the bridge connects out to a relay, and phones and wall screens away from home
reach the bridge through it. From milestone 8 that's normally the shared
HomeRadar relay that the developer runs on their Cloudflare account (it comes
with Plus and Pro); anyone can still run their own instead. Everything phones
and the bridge exchange is encrypted between them before it reaches the relay,
so the relay passes along messages it can't read. What it can see is listed
[below](#what-the-relay-can-see).

**Plans (milestone 8) are the only thing that collects data.** Buying Plus or
Pro goes through the App Store or Google Play and RevenueCat, which keep the
purchase history under a random ID for the bridge (no name, no email, no
account to sign up for). The shared relay checks that ID with RevenueCat.
Details in [Plans and purchases](#plans-and-purchases-milestone-8).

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
| Radar names, entity ids and raw targets (x/y in mm; from milestone 9 also read from a room box's `x,y` sensors) | Read live by the bridge; sent to paired phones; memory only | No | M2 |
| Room box Wi-Fi signal (dBm) | Read live by the bridge from Home Assistant, shown on the setup page's Room sensors card; memory only, never sent to phones | No | M9 |
| Room box Bluetooth heard: how many Bluetooth adverts the box heard in the last minute (a count, no addresses or names) | Read live by the bridge from Home Assistant, shown on the setup page; memory only, never sent to phones | No | M9 |
| Room box radar link (whether the board can hear its radar) and the radar's firmware version, plus whether the radar's own Bluetooth is on | Read live by the bridge from Home Assistant, shown on the setup page; memory only, never sent to phones | No | M9 |
| How many radar readings arrived in the last minute, and when each radar last saw someone (a time, no position) | Worked out on the bridge from Home Assistant's updates, shown on the setup page; memory only, never sent to phones | No | M9 |
| Activity history: room visits of household members (people with a phone on the bridge). Each visit is the person's id, the room's or Home Assistant area's id and name, and when they walked in and out. No positions, no visitors or pets, nothing shorter than 30 s. | Bridge only: one file per day in `history/` next to `bridge.json` (`history/YYYY-MM-DD.jsonl`, folder mode 0700, files 0600), plus `history/ongoing.json` for visits still going on. Kept for the plan's time (milestone 8): the last 24 hours on Free, 30 days on Plus, 90 on Pro; when a plan ends, 7 more days, then trimmed to 24 hours. `HISTORY_DAYS` / the add-on's `history_days` (1–365) can only shorten that. Sent to a paired phone only when it opens the Activity tab, one day at a time; the phone keeps it in memory while the tab shows it and never saves it. Deleted for everyone with **Delete activity history** (Activity tab or the setup page); removing a person deletes theirs. | No | M5 (plan times: M8) |
| The demo's activity history | Made up on the phone for the past 30 days and recorded from the simulation for today; memory only, gone when you leave the demo | No | M5 |
| Wall screens (tablets and computers showing the dashboard): the same pairing as a phone, marked as a screen, plus the bridge's addresses and relay | Browser storage on that tablet or computer (`localStorage` for the dashboard's address), because a browser has no Keychain. Anyone who can use that browser can see the map: remove the screen on the setup page if a tablet goes missing. Bridge: `bridge.json` as "Screen 1", "Screen 2". Screens can't change the plan, upload pictures or delete history. | No | M6 |
| Pairing: bridge id and name, this phone's id and key | Phone: iOS Keychain / Android Keystore via expo-secure-store, marked "this device only" so a backup can't restore it onto another phone, and left out of Android backups (web build for testing: browser storage). Bridge: `bridge.json`, file mode 0600 (`/data` in the add-on). | No | M2 |
| Paired phones on the bridge: label ("Phone 1"), created, paired and last-seen times | Bridge (`bridge.json`) | No | M2 |
| Room boxes added to the bridge itself (without Home Assistant, off by default): name, room, network address, hardware (MAC) address and the box's encryption key | Bridge: `bridge.json` (mode 0600). The key is never shown or logged. When you type it in the app it goes to the bridge encrypted and the phone keeps no copy. **Remove** on the setup page or in the app deletes them. Names and rooms are sent to paired phones, as with Home Assistant; addresses only to phones that can change settings. | No | M10 |
| Phones the bridge finds itself (without Home Assistant, off by default): each person's phone key (IRK), and how strongly each room box hears that phone | The key: kept on the bridge only, `bridge.json` (mode 0600), never shown, logged or sent to phones. It arrives typed in, or from the phone itself when it pairs over Bluetooth; that pairing is removed from the bridge straight away. Removing the person deletes it. Anyone with the key could recognise that phone, so it's treated like a password. Signal strengths: bridge memory, a few seconds; sent to a phone that can change settings while its Set up screen is open. Other people's devices: the bridge sees their changing Bluetooth addresses, and keeps only "not one of ours" per address, in memory, cleared regularly. | No | M10 |
| The setup code of a bridge without Home Assistant (off by default), and which phones can change settings | Bridge: `bridge.json` (mode 0600), and the code's sticker or setup page. The secret in it is deleted when the first phone to use it connects. Never logged. | No | M10 |
| Your Wi-Fi name and password, when you add a kit room box (without Home Assistant, off by default) | Sent from the phone to the bridge encrypted, passed to the box over Bluetooth, and kept only by the box. Neither the bridge nor the app saves it, and it's never logged. The Bluetooth step isn't encrypted: someone in range, listening at that moment, could read it. | No | M10 |
| A kit room box's sticker: the box's hardware (MAC) address and encryption key | On the box itself. Anyone who can read it and is on your Wi-Fi can read that box, so treat it like a password. The app passes it to the bridge encrypted and keeps no copy. | No | M10 |
| A kit's own setup file: its name, setup code and the password of the Pi's own Wi-Fi; and your Wi-Fi's name and password, when you give the Pi your Wi-Fi | On the Pi's card, readable by the system only, but not encrypted: someone who takes the card can read them. The setup code stays there so the power button's reset can use it again. Never logged. Erasing everything with the button removes your Wi-Fi. | No | M10 |
| Looking for an update of a kit's card (only if the card was built with an address for updates) | The Pi downloads one file from that address when an owner opens Set up. Nothing about the home is in the request, but like any website, the server sees the home's internet address. | Yes | M10 |
| Bridge address on your network (IP and `.local` name) | Phone, inside the pairing | No | M2 |
| Phone's IP address | Printed in the bridge's log when a phone pairs at home; not stored. A phone or screen pairing through the relay is logged as "from the relay", without an address. | No | M2 |
| A phone asking to pair (milestone 7): its address on your Wi-Fi, a generic name (iPhone, iPad, Android phone or Browser, never the device's own name), a one-time public key and the six-digit code | Bridge memory while the request waits (3 minutes at most), shown on the setup page; the address is also printed in the bridge's log. On **Approve**, the generic name becomes the phone's label ("iPhone", "iPhone 2") in `bridge.json`. **Decline**, **Cancel** or 3 minutes forgets the request. Requests through the relay are refused. | No | M7 |
| Bridges found on the Wi-Fi with Bonjour: their name, random bridge id and address | Phone memory while the pair screen is open, or while the app looks for your paired bridge because it can't reach it at its saved address. If it finds your bridge at a new address, that address is added to the saved pairing. | No | M7 |
| Remote access settings: the relay's address (the shared `RELAY_URL`, or e.g. `https://homeradar-relay.you.workers.dev` for your own), a random relay id, and a secret token the bridge uses to claim that id (from milestone 8, the bridge's account secret, below) | Bridge: `bridge.json` (mode 0600). Phones and screens get the address and relay id (not the token) inside their pairing, and from the bridge when they connect at home. **Turn off** on the setup page stops using them but keeps them, so turning it back on works without pairing again. | The relay id is part of the address phones connect to. The relay keeps a SHA-256 hash of the token (not the token) in its storage, so no one else can take over the relay id. | M6 |
| Everything a phone or screen gets from the bridge while away from home: positions, people, the plan and its pictures, today's activity | Passes through the relay as encrypted frames, held in the relay's memory only while it's passed on. HomeRadar's relay code stores nothing else. | **Yes, encrypted** (only while remote access is on and a phone or screen is away from home), through the shared relay (the developer's Cloudflare account) or your own. The relay can't decrypt it: the keys are only on the phone or screen and the bridge. | M6 |
| Bridge account: a random 32-byte secret, and the account ID worked out from it (`hr_` and 22 letters and digits, a one-way hash) | Bridge: `bridge.json` (mode 0600). Bridges from milestones 6 and 7 with remote access reuse their relay token as the secret. The account ID (never the secret) is sent to paired phones and shown on the setup page. | **Yes**: the account ID is the "App User ID" that purchases are filed under at RevenueCat, sent by a phone when it opens Plans or checks the plan, and by the shared relay when it checks the plan. The relay works it out from the token, so a bridge can't claim someone else's. | M8 |
| The plan as the bridge knows it: Plus or Pro, when the current period ends, whether it renews, when it was last confirmed | Bridge: `bridge.json`. Sent to paired phones (inside the encrypted connection); the phone remembers the last one in `plan.json` to show it on the start screen, until **Forget bridge** or pairing with another bridge. | No (it comes from the store, through a phone or the relay) | M8 |
| Which bridge account this phone last bought, restored or looked up a plan for | Phone: Keychain / Keystore (expo-secure-store, this device only), so the app knows to keep that bridge's plan up to date | No | M8 |
| Purchase history: which plan was bought, the price, currency and store country, purchase, renewal, cancellation and refund dates, and the store's transaction ids (from the App Store receipt or the Google Play purchase token) | Apple or Google, and RevenueCat (the developer's subscription service), filed under the bridge's account ID. Neither the app nor the bridge stores it. | **Yes**: collected by RevenueCat for the developer. See [Plans and purchases](#plans-and-purchases-milestone-8). | M8 |
| The shared relay's latest answer from RevenueCat: the account ID, the plan, its end date, whether it renews, when it checked | The shared relay's storage (a Cloudflare Durable Object on the developer's account), one per relay id, replaced at each check | **Yes**, on the developer's relay (only for bridges that use it) | M8 |
| Home Assistant access | Inside the HomeRadar app in Home Assistant only, from the Supervisor. On a computer: `HA_TOKEN` in `.env`. **Never on the phone, never sent to it.** | No | M2 |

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
  over your network (or inside the Supervisor for the HomeRadar app in Home
  Assistant).
- Room boxes (milestone 9) ↔ Home Assistant: ESPHome's own encrypted API on
  your network. A box sends Home Assistant its radar readings, its health
  readings and the Bluetooth adverts it hears (as a listen-only Bluetooth
  proxy, for Bermuda); it talks to nothing else.
- Downloads, not data: when you install or update them, Home Assistant
  fetches the HomeRadar app, and ESPHome Device Builder on your Pi fetches
  the room program (at most once a day, when it builds a box), from this
  project's GitHub repository. Nothing about your house is sent. This is
  Home Assistant on your Pi, not the phone app, so it doesn't change the
  store privacy answers.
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
- **Plans** (milestone 8): the app talks to RevenueCat over HTTPS
  (`api.revenuecat.com`) only as described in
  [Plans and purchases](#plans-and-purchases-milestone-8), and the purchase
  itself happens in the App Store's or Google Play's own sheet. The shared
  relay asks RevenueCat's REST API over HTTPS too. The bridge never talks to
  RevenueCat or the stores: it hears about the plan from a phone or the relay.
- The pairing key in a screen's dashboard address sits after `#`, which
  browsers never send to a server, and the dashboard removes it from the
  address bar once it has read it.

### Plans and purchases (milestone 8)

- **Nothing happens until it's needed.** The app sets up RevenueCat the first
  time you open **Plans** (start screen), or when the bridge says it has (or
  had) a plan, or when this phone bought one for it before. A phone that never
  opens Plans, paired with a bridge on Free, never talks to RevenueCat.
- **What the RevenueCat SDK sends.** The bridge's account ID (as the App User
  ID), the store's receipt or purchase token when you buy or restore, and the
  request details any app's network call includes: the phone's IP address,
  the platform and OS version, the app and SDK versions, the language and the
  store's country. It's configured so it sends **no device identifiers**
  (`deviceIdentifierCollectionMode: MANUAL_ONLY`: no IDFV, no advertising
  ID), **no diagnostics** (`diagnosticsEnabled: false`) and **no ad
  attribution** (`adTrackingEnabled: false`); the app sets no attributes, no
  email and no name. RevenueCat's own iOS privacy manifest declares Purchase
  History only, not linked to the user, not used for tracking, for App
  Functionality (checked for `react-native-purchases` 12.4.0). Check
  RevenueCat's data-handling page and SDK release notes when you upgrade it.
- **What the phone tells the bridge.** After buying, restoring, or looking
  the plan up, the phone sends the bridge `{plan, end date, renews}` for its
  account, encrypted like everything else. The bridge keeps it and works out
  how long to keep history.
- **What the shared relay does.** When a bridge connects to it, and again
  every few hours (at the latest when the plan's period ends), the relay asks
  RevenueCat's REST API about the account ID it works out from the bridge's
  token, with the developer's secret key (a Cloudflare secret, never in the
  app or this repository). RevenueCat creates an empty customer for an ID it
  hasn't seen, so every bridge that turns on remote access with the shared
  relay has a RevenueCat customer record (an ID and no purchases) even if it
  never buys. The relay keeps the latest answer (above) and tells the bridge.
  A relay you run yourself without `REVENUECAT_SECRET_KEY` checks nothing and
  sends nothing to RevenueCat.
- **Deleting it.** Purchase history is kept by Apple or Google, and by
  RevenueCat for as long as the developer's RevenueCat project keeps it.
  RevenueCat can delete a customer (Customers → the account ID → Delete
  customer, or its REST API) when someone asks; the account ID is on the
  bridge's setup page under **Plan**. The store keeps its own records
  regardless. The relay's stored answer is replaced at every check.

### What the relay can see

Even though it can't read messages, the relay (and so Cloudflare) handles:

- The IP addresses of the bridge and of phones and screens away from home,
  when each one connects and for how long, and how many messages pass and how
  big they are.
- The bridge id and the phone's or screen's id, which are random and sent
  unencrypted at the start of each connection (the same as on your Wi-Fi).
- Your relay id, which is in the address.

With the shared relay (milestone 8) it also sees the bridge's token when the
bridge connects (it keeps only its hash, above), works out the account ID from
it, and keeps the plan answer from RevenueCat.

HomeRadar's relay code doesn't record any of the rest: it logs nothing, and
Workers logs, Logpush and Wrangler's usage reports are switched off in
`apps/relay/wrangler.jsonc`. Keep them off when you deploy the shared relay:
turning on logs would make IP addresses and connection times something the
developer collects, and the label would need to say so. Cloudflare's own
handling of requests is covered by Cloudflare's privacy policy, not by
HomeRadar.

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

Buying plans (milestone 8) needs no permission prompt. The Android build gets
Google Play's billing permission (`com.android.vending.BILLING`) from the
billing library; the iOS app uses In-App Purchase, a capability EAS turns on
for the app's identifier.

Microphone access is switched off (removed from the app on both platforms).
Face ID is not used: the pairing key is protected by the Keychain without it.
The Android build also removes three permissions that libraries would
otherwise add: drawing over other apps (`SYSTEM_ALERT_WINDOW`) and reading or
writing shared storage (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`).
What's left in the app's own manifest is the camera, the internet (which is
how it reaches your bridge on the Wi-Fi, and RevenueCat for plans) and
vibration. Libraries can still
add to the final list when the build merges manifests, which couldn't be run
here: check it in the Play Console (App bundle explorer → Permissions) after
the first upload. Development builds put drawing over other apps back on
purpose, for Expo's developer menu; store builds don't have it.

## Filling in the store forms (milestone 8)

These are the answers once the app sells plans. The answers for milestone 7
(no plans) were "Data Not Collected" / "No data collected"; they're kept
[below](#before-milestone-8) for reference.

### App Store Connect: App Privacy

1. **App Privacy → Get Started.** "Do you or your third-party partners
   collect data from this app?" → **Yes, we collect data from this app.**
2. Data types: tick only these two.
   - **Purchases → Purchase History.**
   - **Identifiers → User ID** (the bridge's account ID, which RevenueCat
     files the purchases under).
3. For each of the two, answer:
   - **Purposes:** App Functionality only (unlocking the plan, and telling the
     bridge how long to keep history). Not Analytics, not Product
     Personalization, not Developer's Advertising or Marketing, not
     Third-Party Advertising, not Other.
   - **Is it linked to the user's identity?** → **Yes.** This is the
     conservative answer: the purchases are kept under one ID per household,
     and the store ties them to the Apple Account that paid. RevenueCat's own
     manifest says "not linked" for its part, but the label covers what the
     app does as a whole, and saying "linked" when unsure is allowed while
     the reverse isn't.
   - **Used for tracking?** → **No.** Nothing is shared with data brokers or
     used for ads.
4. **Privacy Policy URL**: the page in
   [`PRIVACY-POLICY.md`](PRIVACY-POLICY.md) (also in `release.json` as
   `privacyPolicyUrl`, and linked from the Plans screen).
5. The label then shows **Data Linked to You: Purchases, Identifiers**, and
   nothing under Data Used to Track You.

Everything else stays uncollected: plans, people, positions, sensors and
history only go between the user's phones and their own bridge, and through
the relay only end-to-end encrypted. IP addresses reach the relay only to answer the request
(the relay keeps no logs). If you ever keep IP addresses (relay logs, say),
re-read Apple's definitions: Apple has no "IP address" type, and **Location →
Coarse Location** applies only if they're used to work out where people are,
which HomeRadar doesn't do.

The iOS privacy manifest (`PrivacyInfo.xcprivacy`, from `app.config.ts`)
declares the same two types (Purchase History and User ID: linked, not
tracking, App Functionality), and no tracking domains. RevenueCat's SDK and
the Expo libraries add their own manifests, which Xcode merges into the
privacy report.

**Subscriptions also need** (App Review checks these): the plan's name,
length and price shown before buying (the Plans screen shows the store's
price and period, and any free trial or introductory price); a working
**Restore purchases**; links to the **privacy policy** and **terms of use**
(the Plans screen has both, from `release.json`; `termsUrl` defaults to
Apple's standard EULA); and the auto-renewal wording (on the Plans screen). In
App Store Connect, also put the terms link in the app description or the
**License Agreement** field.

### Google Play Console: Data safety

1. "Does your app collect or share any of the required user data types?" →
   **Yes.**
2. "Is all of the user data collected by your app encrypted in transit?" →
   **Yes** (HTTPS to RevenueCat and the stores; the relay is `wss://`, and the
   home data inside it is end-to-end encrypted too).
3. "Which of the following methods of account creation does your app
   support?" → **My app does not allow users to create an account.** There's
   nothing to sign up for: the bridge makes its own random ID.
4. Data types: tick only these two.
   - **Financial info → Purchase history.**
   - **Personal info → User IDs** (the bridge's account ID).
5. For each of the two:
   - **Collected:** Yes. **Shared:** No. RevenueCat processes it for the
     developer as a service provider, which Google doesn't count as sharing.
   - **Processed ephemerally?** No (RevenueCat keeps it).
   - **Required or optional?** Users can choose: nothing is collected unless
     someone opens Plans or the bridge uses the shared relay.
   - **Why:** App functionality. (Not Analytics, not Advertising, not
     Personalization, not Fraud prevention, not Account management.)
6. **Data deletion:** say users can ask for their data to be deleted, using
   the contact in the privacy policy (the README explains how to delete a
   customer in RevenueCat).
7. **Privacy policy URL**: the same page as for Apple.

The form then shows "Data collected: Financial info, Personal info" and "No
data shared with third parties". Elsewhere in the Play Console (not part of
Data safety): **Ads** → No ads. **App access** → some features need a
HomeRadar bridge, so say so and point reviewers to **Try demo** (the README
has text to paste). **Monetization → Subscriptions**: the products (README).

### Before milestone 8

Until the app sold plans, both forms were "no data": App Store Connect →
**No, we do not collect data from this app** (label: **Data Not Collected**),
and Google Play → **No** (label: "No data collected"). That's still what a
build without RevenueCat keys does, but the store listing follows the build
people download, so use the milestone 8 answers for any build that sells
plans.

## Apple privacy label: what isn't collected, and why

Apple counts data as collected when it is sent off the device in a way that
you (the developer) or a third party can access for longer than it takes to
answer the request. Floor plans, people, positions and sensor readings only
travel between the phone and the user's own bridge, encrypted, so none of
them are collected. That held through milestones 3 (shared plans), 4 (fusion
on the bridge), 5 (activity history on the bridge) and 7 (Bonjour, pairing
by approval).

Remote access (milestone 6) doesn't change that, even through the shared
relay the developer runs from milestone 8: the relay forwards messages that
are encrypted between the user's phone and their bridge, which neither the
developer nor Cloudflare can read, and keeps nothing beyond passing them on.
What the shared relay does keep (the token's hash and the plan answer) is
about the purchase and the account ID, which the label already lists.

## What will change the label

| Future feature | Likely label entries | Notes |
| --- | --- | --- |
| Turning on logs for the shared relay (Workers logs, Logpush) | Possibly Identifiers or Usage data (IP addresses, connection times) | Keep them off. If you need them, re-read Apple's and Google's definitions first. |
| RevenueCat paywalls, attribution, or customer attributes (email, name) | Usage data (product interaction), Contact info | Not used now. |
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
