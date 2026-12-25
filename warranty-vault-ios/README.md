# Warranty Vault: scan receipts and track warranties on iPhone

Warranty Vault keeps receipts and tells you before a warranty ends. Scan a receipt and it fills in the store, date, price, item and warranty length for you to check. Everything happens on the phone, so there's no account and no server.

## What it does

- **Scans receipts.** Use the camera, a photo, or a PDF from an emailed receipt.
- **Reads them for you.** It looks for the store, purchase date, items and prices, warranty length and serial number, in English and Spanish. Everything can be corrected before you save.
- **Shows what's still covered.** Items are grouped into ending soon (30 days or less), covered, and ended.
- **Reminds you in time.** By default 30 days and 7 days before the end. You choose the days and the time.
- **Handles real warranties.** Any length in days, months or years, an exact end date, or lifetime.
- **Finds things again.** Search covers names, stores, notes and any text printed on the receipt.
- **Helps with claims.** Share the receipt as a PDF, and copy the serial number.
- **Several items on one receipt.** Add the second item without scanning again.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `WarrantyVault.xcodeproj`.
2. Choose an iPhone simulator and press **Run**.

The simulator has no camera, so **Scan Receipt** uses a made-up sample receipt there. It goes through the same text recognition as a real one.

To run it on your own iPhone, select the WarrantyVault target, open **Signing & Capabilities**, and choose your team. If Xcode says the bundle identifier is taken, change it there too.

To see that reminders reach your phone, open **Settings** in the app and tap **Send a Test Reminder**.

## How it's organized

| Folder | Contents |
|---|---|
| `VaultKit/` | The rules: warranty dates, which reminders to schedule, and picking facts out of receipt text. It has no UI, so its tests also run on Linux. |
| `WarrantyVault/Scanning/` | The camera, photo and file pickers, text recognition (Apple's Vision framework), and PDFs. |
| `WarrantyVault/Data/` | Saved items and receipt images (SwiftData). Every change goes through `VaultStore`, which saves it and updates the reminders. |
| `WarrantyVault/Reminders/` | Hands reminders to iOS and opens the item when one is tapped. |
| `WarrantyVault/Views/` | The screens (SwiftUI). |

Things worth knowing before you change the code:

- **Dates are calendar days, not timestamps.** A warranty ending on March 3 still ends on March 3 when the phone changes time zone.
- **iOS keeps at most 64 pending notifications per app and drops the rest without warning.** `ReminderPlanner` picks 60, and every item's next reminder comes before anyone's second one. The plan is refreshed whenever the app opens or an item changes.
- **A scan only fills empty fields.** It never replaces something the owner typed.

### When a receipt is read wrong

Receipt wording varies a lot between stores, so expect to add to this. The word lists are at the bottom of `ReceiptParser.swift`, and store names are in `StoreFinder.swift`. Paste the receipt's text into a new test in `ReceiptParserTests.swift`, then adjust the lists until it passes.

## Tests

```bash
swift test --package-path VaultKit
```

That covers the rules. In Xcode, **Product → Test** runs the UI tests. One scans the sample receipt and checks every field, and another waits about three minutes for a real notification to arrive, then taps it. Both sets run on GitHub for every push that changes this folder.

## Not included yet

- Syncing between devices. Items are in the iPhone's backups, but only there.
- Sending a receipt to the app straight from Mail or another app. Save it to Files and import it.
