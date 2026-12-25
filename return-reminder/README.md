# Return Reminder

An iPhone and iPad app that scans a receipt, works out the last day you can return what you bought, and reminds you before it passes.

## What it does

1. **Scan** a receipt with the camera, pick a photo, or type the details in.
2. **Check** the store, total, purchase date and return deadline it read. You can change any of them.
3. **Get reminded** 7 days before, 1 day before, and on the last day at 9:00. Days and time can be changed in Settings.

From a reminder you can mark the item as returned or ask to be reminded again tomorrow.

Receipts are read with Apple's on-device text recognition and stored on the device. There is no account and no server.

## How the deadline is chosen

The app uses the first of these it can find, and always says which one it used:

1. A "return by" date printed on the receipt
2. A window printed on the receipt, such as "within 30 days" (the shortest, if there are several)
3. The store's usual window, from the list in `StorePolicy.swift`
4. Your default window from Settings, 30 days to start with

The last two are **estimates**, and the app labels them that way. Stores change their policies, make exceptions for some items, and often extend returns over the holidays, so check the store's own policy when it matters. The store list covers 12 large US stores and needs a review now and then.

Receipts in English and Spanish are understood. The app itself is in English.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 or later.

1. Open `ReturnReminder.xcodeproj`.
2. Select the **ReturnReminder** target, then **Signing & Capabilities**. Choose your team, and replace `com.example.ReturnReminder` with a bundle identifier of your own.
3. Pick your iPhone and press Run.

The simulator has no camera. There, use **+ → Scan Sample Receipt** to try the whole flow, or turn on the `-demoData` launch argument in the scheme to start with sample receipts.

## How it's built

| Folder | Contents |
| --- | --- |
| `ReturnReminderCore/` | Swift package with the receipt parsing, deadline and reminder rules. No Apple-only frameworks, so its tests also run on Linux. |
| `ReturnReminder/` | The app: SwiftUI, SwiftData, VisionKit, Vision and UserNotifications |
| `ReturnReminderTests/` | Text recognition on a drawn receipt, and saving |
| `ReturnReminderUITests/` | Scan, save, mark as returned, delete, settings |

To run the core tests on their own:

```bash
swift test --package-path ReturnReminderCore
```

The `Return Reminder` GitHub Actions workflow runs every test and a release build on each push that touches this folder.
