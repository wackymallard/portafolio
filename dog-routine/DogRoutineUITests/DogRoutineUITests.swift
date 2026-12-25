import XCTest

final class DogRoutineUITests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    /// Each test keeps its data in its own folder.
    private func launch(_ arguments: String..., fresh: Bool = true) {
        let test = name.filter(\.isLetter)
        app.launchArguments = ["-testStorage", test] + (fresh ? ["--fresh"] : []) + arguments
        app.launch()
    }

    private func setUpLuna() {
        let dogName = app.textFields["dogName"]
        XCTAssertTrue(dogName.waitForExistence(timeout: 10))
        dogName.tap()
        dogName.typeText("Luna")
        let myName = app.textFields["myName"]
        myName.tap()
        myName.typeText("Juan\n")
        app.buttons["Get started"].tap()
        XCTAssertTrue(app.buttons["log-meal"].waitForExistence(timeout: 5))
    }

    private func snapshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func progress(_ kind: String) -> String {
        app.staticTexts["progress-\(kind)"].label
    }

    private func last(_ kind: String) -> XCUIElement {
        app.descendants(matching: .any)["last-\(kind)"].firstMatch
    }

    func testSetUpLogAndAvoidFeedingTwice() {
        launch()
        XCTAssertTrue(app.buttons["Get started"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Get started"].isEnabled)
        snapshot("welcome")
        setUpLuna()
        XCTAssertEqual(progress("meal"), "0 of 2 today")
        snapshot("first-day")

        app.buttons["log-meal"].tap()
        XCTAssertTrue(last("meal").waitForExistence(timeout: 5))
        XCTAssertTrue(last("meal").label.hasPrefix("Last fed by Juan, just now"), last("meal").label)
        XCTAssertEqual(progress("meal"), "1 of 2 today")
        snapshot("logged-with-undo")

        // A second tap asks first, and Cancel leaves everything as it was.
        app.buttons["log-meal"].tap()
        let alert = app.alerts["Luna was already fed"]
        XCTAssertTrue(alert.waitForExistence(timeout: 5))
        snapshot("already-fed")
        alert.buttons["Cancel"].tap()
        XCTAssertEqual(progress("meal"), "1 of 2 today")

        app.buttons["log-meal"].tap()
        XCTAssertTrue(alert.waitForExistence(timeout: 5))
        alert.buttons["Log it anyway"].tap()
        XCTAssertTrue(app.staticTexts["2 of 2 today"].waitForExistence(timeout: 5))

        app.buttons["undo"].tap()
        XCTAssertTrue(app.staticTexts["1 of 2 today"].waitForExistence(timeout: 5))

        // Still there the next time the app opens.
        app.terminate()
        launch(fresh: false)
        XCTAssertTrue(last("meal").waitForExistence(timeout: 10))
        XCTAssertEqual(progress("meal"), "1 of 2 today")
    }

    func testLogForSomeoneElseThenDeleteIt() {
        launch()
        setUpLuna()

        app.tabBars.buttons["Family"].tap()
        app.buttons["Add someone"].tap()
        let name = app.textFields["memberName"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Mom")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.staticTexts["Mom"].waitForExistence(timeout: 5))

        app.tabBars.buttons["Today"].tap()
        app.buttons["Add entry"].tap()
        app.buttons["Walked"].tap()
        app.buttons["who"].tap()
        app.buttons["Mom"].tap()
        snapshot("new-entry")
        app.buttons["Save"].tap()
        XCTAssertTrue(last("walk").waitForExistence(timeout: 5))
        XCTAssertTrue(last("walk").label.hasPrefix("Last walked by Mom"), last("walk").label)

        app.tabBars.buttons["History"].tap()
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Mom walked Luna'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        app.buttons["Delete entry"].tap()
        XCTAssertTrue(app.staticTexts["Nothing logged yet"].waitForExistence(timeout: 5))
    }

    func testSwitchingWhoIsLogging() {
        launch("--demo")
        let menu = app.buttons["loggingAs"]
        XCTAssertTrue(menu.waitForExistence(timeout: 10))
        menu.tap()
        app.buttons["Dad"].tap()
        XCTAssertTrue(app.buttons.containing(NSPredicate(format: "label CONTAINS 'Logging as Dad'"))
            .firstMatch.waitForExistence(timeout: 5))
    }

    func testScreenshots() {
        launch("--demo")
        XCTAssertTrue(last("meal").waitForExistence(timeout: 10))
        snapshot("today")
        app.tabBars.buttons["History"].tap()
        snapshot("history")
        app.tabBars.buttons["Family"].tap()
        snapshot("family")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Sam'")).firstMatch.tap()
        XCTAssertTrue(app.textFields["memberName"].waitForExistence(timeout: 5))
        snapshot("edit-person")
        app.terminate()

        launch("--demo", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL")
        XCTAssertTrue(last("meal").waitForExistence(timeout: 10))
        snapshot("today-large-text")
        app.terminate()

        XCUIDevice.shared.appearance = .dark
        defer { XCUIDevice.shared.appearance = .light }
        launch("--demo")
        XCTAssertTrue(last("meal").waitForExistence(timeout: 10))
        snapshot("today-dark")
    }

    /// Runs only in a build with family sharing, on a simulator without an iCloud account.
    func testSharingAsksForICloudWhenSignedOut() throws {
        launch("--demo")
        XCTAssertTrue(app.buttons["log-meal"].waitForExistence(timeout: 10))
        app.tabBars.buttons["Family"].tap()
        try XCTSkipIf(app.staticTexts["This device only"].waitForExistence(timeout: 3), "Built without sharing")

        let message = app.staticTexts["Sign in to iCloud to share"]
        if !message.waitForExistence(timeout: 20) { app.swipeUp() }
        XCTAssertTrue(message.exists)
        snapshot("sharing-signed-out")

        // Logging keeps working meanwhile.
        app.tabBars.buttons["Today"].tap()
        XCTAssertTrue(app.buttons["log-walk"].isHittable)
    }
}
