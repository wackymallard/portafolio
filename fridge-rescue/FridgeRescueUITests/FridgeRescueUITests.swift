import XCTest

final class FridgeRescueUITests: XCTestCase {
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() {
        continueAfterFailure = false
    }

    @MainActor
    func testAddingFoodSchedulesAndDeliversReminders() {
        let app = launch("--empty")
        app.buttons["Add your first food"].tap()

        let name = app.textFields["Name, such as milk"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Save"].isEnabled, "A food needs a name")
        name.tap()
        name.typeText("Milk")
        app.buttons["Expires in 3 days"].tap()
        capture("Add food")
        app.buttons["Save"].tap()
        allowNotificationsIfAsked()

        XCTAssertTrue(row(startingWith: "Milk, expires in 3 days", in: app).waitForExistence(timeout: 5))

        app.tabBars.buttons["Settings"].tap()
        XCTAssertTrue(app.staticTexts["Next reminder"].waitForExistence(timeout: 5))
        let nothingScheduled = app.staticTexts["None scheduled"]
        let isScheduled = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: nothingScheduled)
        wait(for: [isScheduled], timeout: 10)

        let test = app.buttons["Send a test reminder"]
        if !test.isHittable { app.swipeUp() }
        test.tap()
        let banner = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Reminders are working'")).firstMatch
        XCTAssertTrue(banner.waitForExistence(timeout: 20), "The notification never appeared")
        Thread.sleep(forTimeInterval: 1.5)
        capture("Reminder")

        XCUIDevice.shared.press(.home)
        let icon = springboard.icons["Fridge Rescue"]
        XCTAssertTrue(icon.waitForExistence(timeout: 5))
        for _ in 0..<3 where !icon.isHittable { springboard.swipeLeft() }
        Thread.sleep(forTimeInterval: 1.5)
        capture("Home screen")
    }

    @MainActor
    func testEatingFoodMovesItToTheLogAndCanBeUndone() {
        let app = launch("--demo-data")
        let milk = row(startingWith: "Milk, expires today", in: app)
        XCTAssertTrue(milk.waitForExistence(timeout: 5))
        capture("Food list")

        milk.swipeRight()
        app.buttons["Eaten"].tap()
        XCTAssertTrue(app.staticTexts["Milk eaten"].waitForExistence(timeout: 5))
        capture("Undo")
        app.buttons["Undo"].tap()
        XCTAssertTrue(milk.waitForExistence(timeout: 5))

        milk.tap()
        XCTAssertTrue(app.navigationBars["Edit food"].waitForExistence(timeout: 5))
        capture("Edit food")
        let eaten = app.buttons["Mark as eaten"]
        if !eaten.isHittable { app.swipeUp() }
        eaten.tap()
        XCTAssertTrue(app.staticTexts["Milk eaten"].waitForExistence(timeout: 5))

        app.tabBars.buttons["Log"].tap()
        XCTAssertTrue(app.staticTexts["You ate 83% of the food you logged."].waitForExistence(timeout: 5))
        capture("Log")

        app.tabBars.buttons["Settings"].tap()
        XCTAssertTrue(app.staticTexts["Next reminder"].waitForExistence(timeout: 5))
        capture("Settings")
    }

    @MainActor
    func testDeletingFood() {
        let app = launch("--demo-data")
        let ham = row(startingWith: "Smoked ham, expired yesterday", in: app)
        XCTAssertTrue(ham.waitForExistence(timeout: 5))

        // Delete it from the log while the undo bar on the food list still refers to it.
        ham.swipeLeft()
        app.buttons["Tossed"].tap()
        app.tabBars.buttons["Log"].tap()
        let logged = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Smoked ham'")).firstMatch
        XCTAssertTrue(logged.waitForExistence(timeout: 5))
        logged.swipeLeft()
        app.buttons["Delete"].tap()
        XCTAssertTrue(logged.waitForNonExistence(timeout: 5))
        app.tabBars.buttons["Food"].tap()

        // Delete it from its own edit form.
        let salmon = row(startingWith: "Salmon", in: app)
        XCTAssertTrue(salmon.waitForExistence(timeout: 5))
        salmon.tap()
        XCTAssertTrue(app.navigationBars["Edit food"].waitForExistence(timeout: 5))
        app.swipeUp()
        app.buttons["Delete"].tap()
        XCTAssertTrue(app.staticTexts["Delete Salmon fillets?"].waitForExistence(timeout: 5))
        app.buttons["Delete food"].tap()
        XCTAssertTrue(salmon.waitForNonExistence(timeout: 5))
    }

    @MainActor
    func testDarkMode() {
        let app = launch("--demo-data", "--dark")
        XCTAssertTrue(row(startingWith: "Milk", in: app).waitForExistence(timeout: 5))
        capture("Food list dark")
        app.tabBars.buttons["Log"].tap()
        capture("Log dark")
        app.tabBars.buttons["Food"].tap()
        row(startingWith: "Milk", in: app).tap()
        XCTAssertTrue(app.navigationBars["Edit food"].waitForExistence(timeout: 5))
        capture("Edit food dark")
    }

    @MainActor
    private func launch(_ arguments: String...) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = arguments
        app.launch()
        return app
    }

    @MainActor
    private func row(startingWith label: String, in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", label)).firstMatch
    }

    @MainActor
    private func allowNotificationsIfAsked() {
        let allow = springboard.buttons["Allow"]
        if allow.waitForExistence(timeout: 5) { allow.tap() }
    }

    @MainActor
    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
