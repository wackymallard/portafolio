import XCTest

final class HomeMaintenanceUITests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() {
        continueAfterFailure = false
    }

    /// First launch to a finished task: choose jobs, allow notifications, mark one done, undo it.
    func testChoosingTasksThenCompletingAndUndoing() {
        launch()
        app.buttons["Choose Tasks"].tap()
        tapTemplate("Test smoke and CO alarms")
        tapTemplate("Replace air filter")
        capture("add-tasks")
        app.buttons["Add 2"].tap()
        allowNotificationsIfAsked()

        let markDone = app.buttons["Mark Test smoke and CO alarms done"]
        XCTAssertTrue(markDone.waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Due in 3 days"].exists)

        markDone.tap()
        XCTAssertTrue(app.buttons["Undo"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Due in 3 days"].exists)

        app.buttons["Undo"].tap()
        XCTAssertTrue(app.staticTexts["Due in 3 days"].waitForExistence(timeout: 5))
    }

    /// The point of the app: a real notification arrives while the app is in the background,
    /// and its Mark Done button works without opening the app.
    func testReminderArrivesAndCanBeMarkedDone() throws {
        let now = Calendar.current.dateComponents([.hour, .minute], from: Date())
        let reminderMinutes = now.hour! * 60 + now.minute! + 2
        try XCTSkipIf(reminderMinutes >= 24 * 60, "Too close to midnight for a reminder later today")

        launch("-oneTaskDueToday", "-reminderMinutes", String(reminderMinutes))
        XCTAssertTrue(app.staticTexts["Due today"].waitForExistence(timeout: 10))
        let turnOn = app.buttons["Turn On Reminders"]
        if turnOn.waitForExistence(timeout: 3) { turnOn.tap() }
        allowNotificationsIfAsked()
        XCTAssertTrue(turnOn.waitForNonExistence(timeout: 5))

        XCUIDevice.shared.press(.home)
        let banner = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'Replace air filter'")).firstMatch
        if !banner.waitForExistence(timeout: 150) {
            // Tells a reminder that never came apart from a banner this test failed to spot.
            let top = springboard.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0))
            top.press(forDuration: 0.1, thenDragTo: top.withOffset(CGVector(dx: 0, dy: 600)))
            let isInNotificationCenter = banner.waitForExistence(timeout: 5)
            print("Notification Center:\n\(springboard.debugDescription)")
            XCTFail(isInNotificationCenter ? "The reminder arrived but the banner was missed" : "The reminder never arrived")
        }
        capture("reminder")

        banner.press(forDuration: 1.5)
        let done = springboard.buttons["Mark Done"]
        XCTAssertTrue(done.waitForExistence(timeout: 5))
        capture("reminder-actions")
        done.tap()

        app.activate()
        XCTAssertTrue(app.buttons["Mark Replace air filter done"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.staticTexts["Due today"].exists, "Mark Done on the notification had no effect")
        app.tabBars.buttons["History"].tap()
        XCTAssertTrue(app.staticTexts["Replace air filter"].waitForExistence(timeout: 5))
    }

    func testCreatingEditingAndDeletingATask() {
        launch("-sampleHome")
        createTask(named: "Oil the gate")

        let row = app.staticTexts["Oil the gate"]
        XCTAssertTrue(scroll(to: row))
        row.tap()
        app.buttons["Edit"].tap()
        let name = app.textFields["Name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        type(" hinges", into: name, expecting: "Oil the gate hinges")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.navigationBars["Oil the gate hinges"].waitForExistence(timeout: 5))

        deleteOpenTask()
        XCTAssertFalse(app.staticTexts["Oil the gate hinges"].exists)
    }

    /// The only test that uses the app's real storage. It removes what it adds.
    func testTasksAreStillThereAfterRestarting() {
        app.launch()
        createTask(named: "Restart check")
        XCTAssertTrue(scroll(to: app.staticTexts["Restart check"]))

        app.terminate()
        app.launch()
        let row = app.staticTexts["Restart check"]
        XCTAssertTrue(scroll(to: row), "The task was lost when the app closed")
        row.tap()
        deleteOpenTask()

        app.terminate()
        app.launch()
        XCTAssertTrue(app.navigationBars["Upcoming"].waitForExistence(timeout: 10))
        XCTAssertFalse(row.waitForExistence(timeout: 3), "The deleted task came back")
    }

    func testScreensInLightMode() { captureScreens(dark: false) }

    func testScreensInDarkMode() { captureScreens(dark: true) }

    func testUpcomingAtTheLargestTextSize() {
        launch("-sampleHome", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL")
        XCTAssertTrue(app.staticTexts["4 days overdue"].waitForExistence(timeout: 10))
        capture("largest-text-upcoming")
    }

    // MARK: Helpers

    private func captureScreens(dark: Bool) {
        let name = dark ? "dark" : "light"
        launch("-sampleHome", dark ? "-dark" : "-light")
        XCTAssertTrue(app.staticTexts["4 days overdue"].waitForExistence(timeout: 10))
        capture("\(name)-upcoming")
        XCTAssertEqual(screenIsDark(), dark, "The screenshots aren't in \(name) mode")

        app.staticTexts["Replace air filter"].tap()
        XCTAssertTrue(app.buttons["Mark Done"].waitForExistence(timeout: 5))
        capture("\(name)-detail")
        app.buttons["Mark Done"].tap()
        XCTAssertTrue(app.buttons["Undo"].waitForExistence(timeout: 5))
        capture("\(name)-done")

        app.tabBars.buttons["History"].tap()
        XCTAssertTrue(app.navigationBars["History"].waitForExistence(timeout: 5))
        capture("\(name)-history")
        app.tabBars.buttons["Settings"].tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        capture("\(name)-settings")
    }

    /// Reads a pixel from the left edge, where the plain background shows.
    private func screenIsDark() -> Bool {
        let image = XCUIScreen.main.screenshot().image.cgImage!
        let edge = image.cropping(to: CGRect(x: 6, y: image.height / 2, width: 1, height: 1))!
        let context = CGContext(
            data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 1,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
        context.draw(edge, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        return context.data!.load(as: UInt8.self) < 128
    }

    private func launch(_ arguments: String...) {
        app.launchArguments = ["-temporaryData"] + arguments
        app.launch()
    }

    private func tapTemplate(_ title: String) {
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", title)).firstMatch
        XCTAssertTrue(scroll(to: row), "\(title) isn't in the list")
        row.tap()
    }

    private func createTask(named title: String) {
        app.buttons["Add Task"].tap()
        app.buttons["Create Your Own"].tap()
        let name = app.textFields["Name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        type(title, into: name, expecting: title)
        capture("new-task")
        app.buttons["Save"].tap()
        allowNotificationsIfAsked()
    }

    private func deleteOpenTask() {
        let delete = app.buttons["Delete Task"]
        XCTAssertTrue(scroll(to: delete))
        delete.tap()
        let confirm = app.buttons["Delete Task and History"]
        XCTAssertTrue(confirm.waitForExistence(timeout: 5))
        confirm.tap()
        XCTAssertTrue(app.navigationBars["Upcoming"].waitForExistence(timeout: 5))
    }

    /// Waits for the text to show up. On a freshly started simulator the letters can
    /// appear seconds after they're typed, and Save would store only the first few.
    private func type(_ text: String, into field: XCUIElement, expecting result: String) {
        field.tap()
        field.typeText(text)
        let isShown = expectation(for: NSPredicate(format: "value == %@", result), evaluatedWith: field)
        wait(for: [isShown], timeout: 30)
    }

    private func scroll(to element: XCUIElement) -> Bool {
        _ = element.waitForExistence(timeout: 3)
        for _ in 0..<6 where !(element.exists && element.isHittable) {
            app.swipeUp()
        }
        return element.exists && element.isHittable
    }

    private func allowNotificationsIfAsked() {
        let allow = springboard.buttons["Allow"]
        if allow.waitForExistence(timeout: 5) { allow.tap() }
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
