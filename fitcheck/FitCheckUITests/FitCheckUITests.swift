import XCTest

@MainActor
final class FitCheckUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() async throws {
        continueAfterFailure = false
        app.launchArguments = ["-lengthUnit", "inches"]
    }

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

        app.buttons["Choose a spot"].tap()
        app.buttons["Add a spot"].tap()
        type("80", into: "Width")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.buttons["Spot, Living room wall"].waitForExistence(timeout: 5))
        app.buttons["Save"].tap()
        XCTAssertTrue(app.staticTexts["It's 4½ in too wide for Living room wall."].waitForExistence(timeout: 5))
        XCTAssertEqual(verdict, "Won't fit")

        app.terminate()
        app.launchArguments.removeLast()
        app.launch()
        XCTAssertTrue(app.staticTexts["Won't fit"].waitForExistence(timeout: 10) || app.buttons.containing(
            NSPredicate(format: "label CONTAINS 'Won\\'t fit'")
        ).firstMatch.exists)
    }

    func testAFridgeStaysUprightUnlessToldOtherwise() {
        openDemo()
        app.buttons["Check furniture"].firstMatch.tap()
        app.buttons["Fridge"].tap()
        let toggle = app.switches["Has to stay upright"].firstMatch
        for _ in 0..<4 where !toggle.isHittable { app.swipeUp() }
        XCTAssertEqual(toggle.value as? String, "1")
    }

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
        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        openDemo()
        screenshot("12 Dark furniture")
        open("Oak wardrobe")
        screenshot("13 Dark wardrobe")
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

    // MARK: Helpers

    private var verdict: String {
        let label = app.descendants(matching: .any)["verdict"].firstMatch
        _ = label.waitForExistence(timeout: 5)
        return label.label
    }

    private func openDemo() {
        app.launchArguments.append("-demo")
        app.launch()
    }

    private func open(_ name: String) {
        let row = app.buttons.containing(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        let cell = app.cells.containing(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        (row.waitForExistence(timeout: 5) ? row : cell).tap()
        XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5))
    }

    private func type(_ text: String, into field: String) {
        let field = app.textFields[field].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(text)
    }

    private func screenshot(_ name: String) {
        // Lets transitions and glass effects settle.
        Thread.sleep(forTimeInterval: 0.8)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
