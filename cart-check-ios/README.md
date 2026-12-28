# Cart Check: grocery texts into a shopping checklist

Cart Check turns a text like "can you grab milk, a dozen eggs and 2 loaves of bread on your way home?" into a checklist sorted by aisle. Messages are read on the phone, so there's no account and no server.

![A pasted message being checked, the shopping list, and the list in dark mode](docs/screens.png)

## What it does

- **Reads messages the way people write them.** It understands requests, bulleted lists, "2 lbs", "x3", "a dozen", emoji, and lists with no commas, in English and Spanish. It skips the rest: greetings, "on your way home", and things you "already have".
- **Lets you check first.** Pasting a message shows what was found. Anything that may not be a grocery is listed separately and left unticked.
- **Sorts by aisle.** Move an item to another aisle and it's remembered for next time.
- **Shows who asked.** Two people asking for milk share one row with both names. The larger amount wins, so reading the same message twice changes nothing.
- **Can add messages automatically.** See below.
- **Works for quick additions too.** Type "2 avocados, limes" at the bottom, or say "Add to Cart Check" to Siri.

Tap an item when it's in the cart. Swipe it to edit or delete.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `CartCheck.xcodeproj`.
2. Choose an iPhone simulator and press **Run**.

To try the Shortcuts action in a simulator, use iOS 27 or iOS 26.4. iOS 26.5 simulators can't run any app's shortcuts, because of [a bug on Apple's side](https://developer.apple.com/forums/thread/836585).

To run it on your own iPhone, select the CartCheck target, open **Signing & Capabilities**, and choose your team. If Xcode says the bundle identifier is taken, change it there too.

## Getting messages into the app

Apple doesn't let any app read your messages, so there are two ways in:

- **Copy and paste.** Press and hold the message, tap **Copy**, then tap **Paste** in Cart Check.
- **Automatically, with the Shortcuts app.** Set up one automation per person, and their messages are passed to Cart Check as they arrive. In the app, the menu's **Add Messages Automatically** explains the steps.

Automatic messages add only what's certainly a grocery. If a message might ask for something else, it waits at the top of the list for you to look at.

## How it's organized

| Folder | Contents |
|---|---|
| `CartKit/` | Reading messages: what's being asked for, how much, and which aisle. It has no UI, so its tests also run on Linux. |
| `CartCheck/Data/` | The saved list (SwiftData). Every change goes through `ListStore`. |
| `CartCheck/Shortcuts/` | The action that Shortcuts and Siri run. |
| `CartCheck/Views/` | The screens (SwiftUI). |

### When a message is read wrong

Add the message and what it should produce to `MessageReaderTests.swift`, then adjust the word lists until it passes:

- `Groceries.swift` lists groceries by aisle. A word that's missing here ends up under "Not Sure About These".
- `MessageWords.swift` lists the phrases around them, such as "can you get", "we already have" and "on your way home".

## Tests

```bash
swift test --package-path CartKit
```

That covers reading messages. In Xcode, **Product → Test** also runs the list's rules and the UI tests, which paste a real message and shop from the result. All of them run on GitHub, on iOS 26 and iOS 27, for every push that changes this folder.

## Not included yet

- Sharing one list between phones. The menu can send the list as text, and another copy of Cart Check can read it back.
- Sending text to the app from another app's Share button. Copy it instead.
- Reading screenshots of messages.
