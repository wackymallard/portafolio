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
| Room outlines, names, plan scale | Same as above (`plan.json`) | No | M1 |
| Plan colour setting (dark / original) | Phone | No | M1 |
| Household names and colours | Phone (hard-coded in M1); from milestone 2, the bridge reads them from your Home Assistant setup | No | M1 |
| Bermuda phone entity ids (e.g. `sensor.juan_phone_area`) | Same as household | No | M1 |
| Live positions: room, x/y on the plan, walking or still | Worked out on the bridge (or on the phone in demo mode); sent to paired apps over the local network; kept in memory | No | M1 (simulated), M2 (real) |
| Activity history (room visits over time) | Bridge only, SQLite in the add-on's `/data` folder | No | M5 |
| Radar sensor placement (position, rotation) | Bridge, phone | No | M3 |
| Pairing keys (one per device) | Bridge (`/data`) and the phone's secure storage (Keychain) | No | M2 |
| Bridge address on your network | Phone | No | M2 |
| Home Assistant access | Inside the add-on only, from the Supervisor. Development: `HA_TOKEN` in `.env` on your computer. **Never on the phone.** | No | M2 |

### Photos

The photo picker only gives the app the single image you choose (on iOS it
uses the system picker, which needs no library-wide permission). On import the
image is re-encoded as PNG, which removes photo metadata such as GPS location.

### Permissions the app asks for

| Permission | Why | Since |
| --- | --- | --- |
| Photo library (`NSPhotoLibraryUsageDescription`) | Choosing a floor plan picture | M1 |
| Local network (`NSLocalNetworkUsageDescription`) and Bonjour (`_homeradar._tcp`) | Finding and talking to your bridge | M2 (string present from M1) |
| Camera (`NSCameraUsageDescription`) | Scanning the pairing QR code | M2 |

Camera and microphone access are switched off for the photo picker.

## Apple privacy label today

**Data Not Collected.** Apple counts data as collected when it is sent off the
device in a way that you (the developer) or a third party can access. Floor
plans and positions only travel between the phone and the user's own bridge on
their own network, so none of it is collected.

`app.config.ts` also ships an iOS privacy manifest that declares no tracking
and no collected data types. The Expo libraries include their own manifests
for the system APIs they use.

## What will change the label

| Future feature | Likely label entries | Notes |
| --- | --- | --- |
| Subscriptions through RevenueCat | Purchases (purchase history); Identifiers (user ID); possibly Usage data | Check RevenueCat's own guidance for the SDK version used. Linked to the user, not used for tracking. |
| Remote access through a relay | To be assessed | Aim for end-to-end encryption between phone and bridge, so the relay cannot read positions or plans. |
| Crash reporting, if ever added | Diagnostics (crash data) | Off by default; opt-in only. |
