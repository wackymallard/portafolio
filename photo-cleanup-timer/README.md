# Photo Cleanup Timer

An iPhone app that helps you clear out old photos and videos **five minutes at a time**. Start a session, swipe right to keep and left to delete, and when the timer runs out you confirm what goes. Short sessions, a daily streak and an optional reminder turn a dreaded chore into a small habit.

Planned price: **$9.99/year** (3 free sessions first, optional 1-week free trial). The subscription code is built in but switched off, so the first release can ship free.

## What it does

- **5-minute sessions** with a countdown ring. The clock pauses if you leave the app, so you always get the full five minutes.
- **Swipe to decide**: right keeps a photo or video, left marks it for deletion, Undo takes back the last choice. Buttons and VoiceOver actions work too.
- **Videos play right on the card**, on a loop and muted, with their length shown. Tap the speaker to hear them; sound then stays on for the rest of the session. Muted previews don't stop music you're listening to.
- **Nothing is deleted mid-session.** The summary screen shows everything you marked. Tap one to keep it after all, then delete the rest in one go. iOS asks for confirmation, and deleted items stay in *Recently Deleted* for 30 days.
- **Five ways to review**: oldest first, this week in past years, random throwback (anything over a year old), screenshots, and videos (longest first, since they take the most space). Videos are mixed into the other modes too; turn off *Include videos* in Settings for photo-only sessions.
- **Picks up where you left off.** Anything already reviewed is skipped in later sessions.
- **Progress**: daily streak, photos reviewed and deleted, estimated space cleared, time spent.
- **Daily reminder** notification at a time you choose.
- **Private**: no accounts, no servers, no analytics. Photos and videos never leave the device.

## Run it

Requires a Mac with **Xcode 16 or later**. The app runs on **iOS 17 or later**, iPhone only.

1. Open `PhotoCleanupTimer.xcodeproj`.
2. Select the **PhotoCleanupTimer** target → *Signing & Capabilities*, pick your team, and change the bundle identifier (`com.photocleanuptimer.app`) to one you own.
3. Choose a simulator or your iPhone and press **⌘R**.

The simulator only has a handful of sample photos. Drag images or videos onto the simulator window to add them, or run on a real phone to try it on your library.

## Tests

The timer, review queue, streak and pricing logic live in a small Swift package with unit tests that need no iPhone:

```bash
cd Packages/PhotoCleanupCore && swift test
```

In Xcode, **⌘U** runs the same tests.

## How the code is organised

| Path | What's there |
|---|---|
| `PhotoCleanupTimer/App/AppConfig.swift` | **Settings you'll want to change**: session length, the monetization switch, free sessions, product ID, legal links |
| `PhotoCleanupTimer/Views/Home` | Home screen: streak, start button, review mode picker, stats |
| `PhotoCleanupTimer/Views/Session` | The session: swipe cards, video previews, countdown, summary and deletion |
| `PhotoCleanupTimer/Views/Paywall` | Subscription screen |
| `PhotoCleanupTimer/Views/Settings` | Include videos, reminder, subscription, "review everything again", about |
| `PhotoCleanupTimer/Services` | Photo library access (PhotoKit), subscription (StoreKit 2), reminders, audio for video previews |
| `Packages/PhotoCleanupCore` | Logic with no Apple-only dependencies: `SessionClock`, `ReviewSession`, `ReviewQueueBuilder`, `ProgressSnapshot`, `MonetizationPolicy`, duration and count formatting |
| `PhotoCleanupTimer.storekit` | Local StoreKit test setup: the $9.99/year subscription with a 1-week free trial |

Progress is saved as a small JSON file in the app's Application Support folder.

## Turning on the $9.99/year subscription

Pricing model: new users get **3 free sessions**, then need **Premium at $9.99/year** for unlimited sessions. Change `freeSessionCount` in `AppConfig.swift` to adjust (0 makes it a hard paywall).

**Try it before you charge anything.** In a Debug build, tap the gear icon in the app and turn on *Developer → Preview paywall*. The free-session limit and paywall turn on, and purchases go through `PhotoCleanupTimer.storekit`, so no real money changes hands. Xcode's *Debug → StoreKit → Manage Transactions* lets you refund, expire or renew test purchases. If the paywall says the App Store isn't responding, check that *Product → Scheme → Edit Scheme → Run → Options → StoreKit Configuration* is set to `PhotoCleanupTimer.storekit`.

**To go live:**

1. In App Store Connect, sign the **Paid Apps Agreement** and add banking and tax details.
2. Under your app → *Subscriptions*, create a group (e.g. "Premium") and an auto-renewable subscription with:
   - Product ID `com.photocleanuptimer.premium.yearly` (or change `AppConfig.yearlySubscriptionID` to match yours)
   - Duration 1 year, price $9.99
   - Optional introductory offer: 1 week free
   - A display name, description and review screenshot of the paywall
3. Replace `AppConfig.privacyPolicyURL` with your real privacy policy page.
4. Set `AppConfig.isMonetizationEnabled = true`.
5. Test on a device with a Sandbox account (in the iPhone's Settings app: *Developer → Sandbox Apple Account*).
6. Submit the subscription together with the new app version.

With Apple's Small Business Program (15% commission) each subscriber brings in about **$8.49/year** before taxes; without it, 30% in the first year and 15% after.

## Before submitting to the App Store

- [ ] Your own bundle ID and team.
- [ ] A real privacy policy URL in `AppConfig.swift`, also entered in App Store Connect.
- [ ] App Privacy answers: **Data Not Collected** (the app has no analytics or servers).
- [ ] Screenshots: home screen, a session mid-swipe, a video playing, the summary.
- [ ] The home-screen name "Photo Cleanup Timer" is long and iOS will shorten it under the icon. Set `INFOPLIST_KEY_CFBundleDisplayName` in the target's build settings if you'd rather pick the short name yourself, e.g. "Photo Cleanup".

## Known limits

- iPhone only. It runs on iPad in iPhone mode.
- Videos preview at medium quality so they start quickly. Videos stored only in iCloud download when they come up, which takes a moment on slow connections.
- Choices are held in memory until the summary screen. If iOS closes the app in the middle of a session, that session's choices are lost and those items come back next time.
- "Space cleared" comes from PhotoKit's undocumented `fileSize` value, which many cleanup apps use. The app checks that it exists first and shows nothing if it doesn't.

## Ideas for later

- Find duplicates and near-identical shots with the Vision framework.
- Home Screen widget showing the streak, and a Live Activity for the countdown.
- iPad layout.
- Sync progress across devices with iCloud.
