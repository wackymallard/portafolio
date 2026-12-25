import XCTest

/// Pictures of every screen, to look over by hand.
@MainActor
final class Screenshots: FitCheckTestCase {
    func testScreens() {
        openDemo()
        screenshot("04 Furniture")
        for (index, name) in ["Velvet sofa", "Extra-long sofa", "French door fridge", "Oak wardrobe", "Reading chair"].enumerated() {
            open(name)
            screenshot("0\(index + 5) \(name)")
            app.swipeUp()
            screenshot("0\(index + 5) \(name), lower")
            app.navigationBars.buttons.firstMatch.tap()
        }
        app.tabBars.buttons["My Home"].tap()
        screenshot("10 My Home")
        app.buttons["Add a doorway or turn"].tap()
        app.buttons["Hallway turn"].tap()
        screenshot("11 Hallway turn")
    }

    func testDarkMode() {
        app.launchArguments.append("-dark")
        openDemo()
        screenshot("12 Dark furniture")
        open("Oak wardrobe")
        screenshot("13 Dark wardrobe")
        app.navigationBars.buttons["Edit"].tap()
        screenshot("13 Dark editor")
    }

    func testLargeText() {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        openDemo()
        screenshot("14 Large text furniture")
        open("French door fridge")
        screenshot("15 Large text fridge")
        app.swipeUp()
        screenshot("16 Large text fridge, lower")
    }
}
