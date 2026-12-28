# RoundTap: a CrossFit round counter for iPhone

One button fills the screen. Tap it to start, then tap it after every round. RoundTap keeps the count and records the split time of each round. Everything stays on the phone, so there's no account and no server.

![The button before the start and after four and five rounds, the splits of a finished workout, and the history](docs/screens.png)

## What it does

- **A button you can't miss.** It covers most of the screen, upright or sideways, and changes color with every round in the order of bumper plates: red, blue, yellow, green. You can see from the floor that a tap counted, and you feel it too.
- **Splits as you go.** The button shows the total time, the round you're in, and how long the last one took.
- **Room for mistakes.** A second tap within a second is ignored. **Undo** takes back the last round, and **Resume** takes back a **Finish** pressed too early, with the clock still right.
- **Nothing to lose.** The screen stays on during a workout. If the phone locks or iOS closes the app, the count and the clock carry on.
- **History.** Finished workouts are kept with their splits, average, and fastest round. You can give each one a name.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `RoundTap.xcodeproj`.
2. Choose an iPhone simulator and press **Run**.

To run it on your own iPhone, select the RoundTap target, open **Signing & Capabilities**, and choose your team. If Xcode says the bundle identifier is taken, change it there too.

## How it's organized

| Folder | Contents |
|---|---|
| `RoundKit/` | The rules: counting, splits, undo, finishing, and saving to disk. It has no UI, so its tests also run on Linux. |
| `RoundTap/WorkoutStore.swift` | Connects the rules to the screens and saves after every tap. |
| `RoundTap/Views/` | The screens (SwiftUI). |

Three decisions are worth knowing before you change the timing code:

- **Only moments are stored, never a running timer.** A workout is its start time and the time each round ended. That's why it survives the app being closed.
- **The time of a workout ends at its last round.** The seconds it takes to reach for Finish aren't part of the score, so they're shown separately.
- **Splits are differences between the whole-second totals on screen,** so they always add up.

## Tests

```bash
swift test --package-path RoundKit
```

That runs the counting tests. In Xcode, **Product → Test** runs the UI tests, which include closing the app in the middle of a workout. Both sets run on GitHub for every push that changes this folder.
