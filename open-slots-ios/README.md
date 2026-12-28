# Open Slots: text people your open appointment times

Open Slots is an iPhone app that reads your calendar, finds the gaps in your working hours, and writes a text message with the times you can offer. You check it and send it.

```
Hi! Here are my next openings:

Mon, Jan 4: 10:30 AM, 1 PM, or 2 PM
Tue, Jan 5: 9 AM, 2 PM, or 4 PM
Thu, Jan 7: 10 AM, 12 PM, or 3:30 PM

Which one works best for you?
```

## What it does

- **Writes the message as soon as you open it.** It suggests three times a day, spread over the day. Tap any time to add it or take it away, or clear a whole day.
- **Sends it your way.** Open it in Messages, copy it, or share it to WhatsApp, Mail or any other app.
- **Fits the appointment.** Choose a length from 15 minutes to 4 hours, the day to start from, and how far to look ahead.
- **Times or ranges.** Offer "9 AM, 11 AM, or 2 PM", or "9 AM - 12 PM or 2 PM - 5 PM".
- **Knows your rules.** Set working hours for each day, a gap for travel, and how much notice you need.
- **Uses your own words.** Change the text before and after the times once, and every message uses it.

It reads every account in the iPhone's Calendar app, such as iCloud, Google and Outlook. The calendar stays on the phone. There's no account and no server.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `OpenSlots.xcodeproj`.
2. Choose an iPhone simulator and press **Run**.

The simulator can't send texts, so it shows **Share Message** where an iPhone shows **Send as Text**.

To run it on your own iPhone, select the OpenSlots target, open **Signing & Capabilities**, and choose your team. If Xcode says the bundle identifier is taken, change it there too.

If your Google or Outlook events are missing, open **Settings** on the iPhone, find **Calendar**, and add the account there.

## What counts as busy

| On your calendar | Counts as busy |
|---|---|
| An event with a start and end time | Yes |
| An event marked as free, cancelled, or that you declined | No |
| An all-day event marked as busy | Yes, the whole day |
| An all-day event marked as free, a birthday or a holiday | No, but the app shows its name on that day |

Many calendars mark all-day events as free even when you're away, so check those days before you send. Settings has a switch for each calendar.

## How it's organized

| Folder | Contents |
|---|---|
| `SlotKit/` | The rules: finding open times, choosing which to suggest, and writing the message. It has no UI, so its tests also run on Linux. |
| `OpenSlots/Calendar/` | Reads the phone's calendars (EventKit). |
| `OpenSlots/Views/` | The screens (SwiftUI). |

Things worth knowing before you change the code:

- **Offered times never overlap.** Two clients can't pick two times that only fit one appointment.
- **The app never adds a time to a day you've changed.** If your calendar changes while you're choosing, times can only drop out of that day.
- **The message avoids special characters.** iOS writes "9 AM" with a special space. One of those makes a carrier split an SMS into parts of 70 characters instead of 160, so `MessageWriter` replaces them.

## Tests

```bash
swift test --package-path SlotKit
```

That covers the rules. In Xcode, **Product > Test** runs the UI tests. One of them answers Apple's permission prompt and reads the simulator's real calendar. Both sets run on GitHub for every push that changes this folder.

## Not included yet

- Booking. When a client picks a time, you add it to your calendar yourself.
- Remembering offers. A time you sent to one person can still be offered to the next.
- Time zones. Times are written in the time zone your phone is in.
