# Dog Routine

An iPhone app that answers one question for the whole family: **who last fed or walked the dog, and when?**

![The Today screen, the already-fed warning, the history, and dark mode](docs/screenshots.png)

- **Today** names the last person to feed and to walk the dog, with today's count against your daily plan. One tap logs "I fed Luna".
- **No second breakfast.** If someone fed the dog in the last 3 hours, or the dog already had every meal of the day, the app says who and when before logging another one. Walks get the same check for 1 hour.
- **Add or fix entries.** Use + to log for someone else or an earlier time. Tap an entry to change it, and Undo to take back the last one.
- **History** lists every meal and walk by day.
- **Family** holds the dog's plan, the people, and invitations to share the routine across phones.

Requires iOS 17 and Xcode 16 or later. There are no third-party dependencies.

## Run it

1. Open `DogRoutine.xcodeproj` in Xcode on a Mac.
2. Pick an iPhone simulator and press Run.

To put it on your own iPhone, first change `APP_BUNDLE_ID` in `Config/App.xcconfig` to something of your own, then choose your team under **Signing & Capabilities**. Any Apple Account works, but with a free one the app stops opening after 7 days until you run it from Xcode again.

## Share it between phones

Sharing is off at first, so everyone logs on one device and switches names on the Today screen. Turning it on lets each person use their own phone. The data travels through your family's iCloud accounts, with no server to run.

It needs a paid [Apple Developer Program](https://developer.apple.com/programs/) membership, because Apple only gives those accounts access to iCloud storage for apps.

1. In `Config/App.xcconfig`, set `FAMILY_SYNC = YES`.
2. In **Signing & Capabilities**, choose your paid team. Under iCloud, check that the container `iCloud.<your bundle id>` is ticked, and add it if it isn't there.
3. Run the app on your iPhone. In **Family**, tap **Invite family** and send the link.
4. Each person installs the app, opens the link, and picks or adds their name.

To install it on other people's phones, use TestFlight. Before the first TestFlight build, log at least one meal in a build run from Xcode, then open the [CloudKit Console](https://icloud.developer.apple.com) and choose **Deploy Schema Changes** to copy the record types to production. Without this step, TestFlight builds can't save to iCloud.

### How sharing behaves

- The person who sets up the dog keeps the routine in their own iCloud. Guests read and write it there.
- The app works offline and catches up later. If two people change the same entry, the latest change wins.
- Joining a family replaces the routine on that phone, after asking.

## How it's put together

| Folder | What's in it |
| --- | --- |
| `RoutineKit/` | The rules: who was last, daily counts, when to ask first, merging, saving to disk. Plain Swift, no UI. |
| `DogRoutine/Views/` | The SwiftUI screens. |
| `DogRoutine/Sharing/` | iCloud sharing with `CKSyncEngine` and a shared record zone. |
| `Config/` | App identifier, the sharing switch, Info.plist and entitlements. |

Run every test with Product > Test in Xcode. The rules can also be tested without Xcode:

```bash
swift test --package-path RoutineKit
```

The `Dog Routine` GitHub workflow builds the app and runs the tests in the iPhone simulator on every push, and attaches screenshots.
