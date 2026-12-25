import XCTest

@MainActor
final class AnswerTests: FitCheckTestCase {
    /// The whole point of the app, from a fresh install to an answer that's still there later.
    func testFromAFreshInstallToAnAnswer() {
        app.launchArguments.append("-startOver")
        app.launch()
        screenshot("01 Welcome")

        app.buttons["Add your front door"].tap()
        type("36", into: "Width")
        type("80", into: "Height")
        app.buttons["Save"].tap()

        app.buttons["Check furniture"].firstMatch.tap()
        type("84", into: "Width")
        app.buttons["½"].tap()
        screenshot("02 Typing a size")
        type("38", into: "Depth")
        type("34", into: "Height")
        app.buttons["Done"].tap()
        app.buttons["Save"].tap()

        XCTAssertEqual(verdict, "It gets in")
        XCTAssertTrue(app.staticTexts["Sofa, 84½ × 38 × 34 in"].exists)
        screenshot("03 First answer")

        app.swipeUp()
        app.buttons["Choose a spot"].tap()
        app.buttons["Add a spot"].tap()
        type("80", into: "Width")
        app.buttons["Save"].tap()
        let chosen = NSPredicate(format: "label CONTAINS 'Living room wall' OR value CONTAINS 'Living room wall'")
        XCTAssertTrue(app.buttons.matching(chosen).firstMatch.waitForExistence(timeout: 5))
        app.buttons["Save"].tap()
        XCTAssertTrue(app.staticTexts["It's 4½ in too wide for Living room wall."].waitForExistence(timeout: 5))
        XCTAssertEqual(verdict, "Won't fit")

        app.terminate()
        app.launchArguments.removeLast()
        app.launch()
        open("Sofa")
        XCTAssertEqual(verdict, "Won't fit")
    }

    func testAFridgeStaysUprightUnlessToldOtherwise() {
        openDemo()
        app.buttons["Check furniture"].firstMatch.tap()
        app.buttons["Fridge"].tap()
        let toggle = app.switches["Has to stay upright"].firstMatch
        for _ in 0..<4 where !toggle.isHittable { app.swipeUp() }
        XCTAssertEqual(toggle.value as? String, "1")
    }
}
