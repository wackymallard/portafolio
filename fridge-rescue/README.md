# Fridge Rescue

An iPhone app that tracks when your food expires and reminds you before it goes to waste.

![The food list, the log and the settings](docs/screenshots.png)

- **Food list** sorted by urgency: expired, use today, next 3 days, this week, later. Filter by fridge, freezer or pantry, or search.
- **Reminders** at a time you pick, on the days you pick (on the day, or 1, 2, 3 or 7 days before). You get one notification a day at most, listing everything that needs using up.
- **Log** of what you ate and what you tossed, with your rescue rate for the last 30 days.
- **Private**: no account, no server, nothing collected. Your list stays on the phone.

Swipe right on a food when you eat it and left when you toss it. Tap it to edit.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `FridgeRescue.xcodeproj`.
2. Pick an iPhone simulator and press **Run** (⌘R).

To run it on your own iPhone, select the **FridgeRescue** target, open **Signing & Capabilities** and choose your team. A free Apple ID works, but the app then stops opening after 7 days until you run it from Xcode again. If Xcode says the bundle identifier is taken, change `com.wackymallard.FridgeRescue` to something of your own.

To start with sample food, go to **Product › Scheme › Edit Scheme › Run › Arguments** and tick `--demo-data`. Sample data is kept in memory and never mixes with your real list.

## How it fits together

| Folder | What it holds |
| --- | --- |
| `FridgeRescue/Core` | Dates, urgency, reminder planning and stats. Plain Swift with no UI. |
| `FridgeRescue/Models` | `FoodItem`, stored with SwiftData, and the sample data. |
| `FridgeRescue/Services` | `ReminderCenter`, which keeps iOS's scheduled notifications matching the plan. |
| `FridgeRescue/Views` | The SwiftUI screens. |

Two decisions worth knowing before you change things:

- **Expiry dates are calendar days, not `Date`s.** A label that says 25 December means that everywhere, so `CalendarDay` stores no time zone.
- **Reminders are one digest per day.** iOS keeps at most 64 pending notifications per app and drops the rest. `ReminderPlanner` works out the whole schedule from the food list, and `RootView` syncs it whenever the food, the settings or the day changes.

## Tests

Press ⌘U in Xcode. The UI tests add food in the simulator, check that a reminder is scheduled and check that a notification appears. GitHub Actions runs the same tests on every push that touches this folder.
