# FitCheck

An iPhone app that tells you whether furniture will fit before you buy it. Measure your doorways and the space once, type or paste a piece's size, and it answers **It fits**, **Tight fit** or **Won't fit**, with a scale drawing of why.

![FitCheck screens: the furniture list, a sofa that fits, a chair that's an inch too wide for the bedroom door, and a wardrobe that can't be stood up](docs/screenshots.png)

There's no account and no server. Everything stays on the phone.

## What it checks

- **Doorways.** Tries the piece upright, on its back and on its side or end, and says which way to carry it. If the store lists a sofa's diagonal depth, it also tries tipping it back.
- **Hallway turns.** Works out whether a long piece can swing around a right-angle turn.
- **Standing it up.** A wardrobe can be shorter than the ceiling and still get stuck on the way up, because its diagonal is longer than its height.
- **The spot.** Width, depth and height where it's going to live.

Less than 2 inches (5 cm) to spare counts as tight. Furniture is treated as a solid box, so the app may turn down a sofa that movers could hook around the door frame, and it says so. Stairs and elevators aren't checked.

Sizes can be pasted straight from a store's page, for example `84" W x 38" D x 34" H` or `Ancho: 213 cm Fondo: 96 cm Alto: 86 cm`.

## Run it

You need a Mac with Xcode 16 or later. Open `FitCheck.xcodeproj`, choose an iPhone simulator and press Run. The app needs iOS 17 or later.

To run it on your own iPhone, select the FitCheck target, open **Signing & Capabilities** and choose your team. If Xcode says the bundle identifier is taken, change `com.wackymallard.FitCheck` there too.

To see it filled with an example home, add `-demo` under **Product > Scheme > Edit Scheme > Run > Arguments**.

## Selling it

The app has no paywall or purchase code. Set it up as a paid app in App Store Connect and pick the price there.

## Code

- `FitKit/` holds the rules, the text parsing and the wording. It has no UI and its tests run anywhere Swift does: `swift test --package-path FitKit`.
- `FitCheck/` is the SwiftUI app. `Plans/` has the drawings.
- `FitCheckUITests/` walks through the app and takes the screenshots.

Every push runs all the tests on GitHub Actions. The screenshots are attached to each run.
