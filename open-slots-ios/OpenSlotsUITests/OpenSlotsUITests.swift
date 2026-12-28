import XCTest

/// Most tests use the sample calendar in LaunchOptions.swift, where it's always
/// Monday, January 4, 2027 at 8:10 AM.
final class OpenSlotsUITests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() {
        continueAfterFailure = false
    }

    // MARK: The message

    func testTheMessageIsReadyAndFollowsEveryChange() {
        launchSample()
        expectMessage(
            """
            Hi! Here are my next openings:

            Mon, Jan 4: 10:30 AM, 1 PM, or 2 PM
            Tue, Jan 5: 9 AM, 2 PM, or 4 PM
            Thu, Jan 7: 10 AM, 12 PM, or 3:30 PM
            Fri, Jan 8: 12 PM, 2 PM, or 4 PM

            Which one works best for you?
            """)

        // Take one time away, add another, and drop a whole day.
        tap(app.buttons["Mon, Jan 4, 1 PM"])
        tap(app.buttons["Tue, Jan 5, 12 PM"])
        XCTAssertTrue(app.buttons["Tue, Jan 5, 12 PM"].isSelected)
        XCTAssertTrue(app.staticTexts["All day: Conference"].exists)
        tap(app.buttons["Clear Thu, Jan 7"])
        expectMessage(
            """
            Hi! Here are my next openings:

            Mon, Jan 4: 10:30 AM or 2 PM
            Tue, Jan 5: 9 AM, 12 PM, 2 PM, or 4 PM
            Fri, Jan 8: 12 PM, 2 PM, or 4 PM

            Which one works best for you?
            """)

        // Ranges start over, except on the day that was cleared.
        tap(app.buttons["Time ranges"], towards: .top)
        expectMessage(
            """
            Hi! Here are my next openings:

            Mon, Jan 4: 10:30 AM - 12 PM or 1 PM - 3 PM
            Tue, Jan 5: 9 AM - 10 AM, 12 PM - 1 PM, or 2 PM - 5 PM
            Fri, Jan 8: 12 PM - 5 PM

            Which one works best for you?
            """)

        tap(app.buttons["Suggest times for Thu, Jan 7"])
        expectMessage(containing: "Thu, Jan 7: 10 AM - 2 PM or 3:30 PM - 5 PM")
    }

    func testChangingTheLengthFindsOtherTimes() {
        launchSample()
        let length = app.buttons.matching(NSPredicate(format: "label CONTAINS '1 hr'")).firstMatch
        tap(length)
        app.buttons["3 hr"].tap()
        expectMessage(
            """
            Hi! Here are my next openings:

            Tue, Jan 5: 2 PM
            Thu, Jan 7: 10 AM
            Fri, Jan 8: 12 PM

            Which one works best for you?
            """)
    }

    func testCopyAndShare() {
        launchSample()
        XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 10))
        let changes = UIPasteboard.general.changeCount
        app.buttons["Copy"].tap()
        XCTAssertTrue(app.buttons["Copied"].waitForExistence(timeout: 10))
        XCTAssertGreaterThan(UIPasteboard.general.changeCount, changes, "Nothing was copied")
        tap(app.buttons["Mon, Jan 4, 1 PM"])
        XCTAssertTrue(app.buttons["Copy"].waitForExistence(timeout: 10), "The old copy still looks current")

        app.buttons["Share Message"].tap()
        XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 20), "The share sheet didn't open")
    }

    // MARK: The phone's calendar

    /// Goes through Apple's permission prompt and reads the simulator's own calendar. The app adds
    /// the events after it has already listed the openings, so this also proves it notices changes.
    func testReadingTheRealCalendar() {
        app.resetAuthorizationStatus(for: .calendar)
        app.launchArguments = ["-temporarySettings", "-addTestEvents"]
        app.launch()
        XCTAssertTrue(app.buttons["Continue"].waitForExistence(timeout: 10))
        capture("welcome")
        app.buttons["Continue"].tap()
        answerCalendarPrompt(buttonStartingWith: "Allow")

        // The first line may be today, which depends on when the test runs, so look at the last one.
        expectMessage(containing: "Hi! Here are my next openings:")
        let isUpdated = NSPredicate { [app] _, _ in
            let lines = app.staticTexts["message"].label.split(separator: "\n")
            // Busy from 9 to 11, and the event at 1 PM is marked as free. All six times are open,
            // and the three suggestions are the first, a middle one and the last.
            return lines.count >= 3 && lines[lines.count - 2].hasSuffix(": 11 AM, 2 PM, or 4 PM")
        }
        let result = XCTWaiter.wait(for: [expectation(for: isUpdated, evaluatedWith: nil)], timeout: 40)
        capture("real-calendar")
        XCTAssertEqual(result, .completed, app.staticTexts["message"].label)
    }

    func testWithoutCalendarAccess() {
        app.resetAuthorizationStatus(for: .calendar)
        app.launchArguments = ["-temporarySettings"]
        app.launch()
        XCTAssertTrue(app.buttons["Continue"].waitForExistence(timeout: 10))
        app.buttons["Continue"].tap()
        answerCalendarPrompt(buttonStartingWith: "Don")
        XCTAssertTrue(app.buttons["Open Settings"].waitForExistence(timeout: 10))
        capture("no-access")
    }

    // MARK: Settings

    /// The only test that saves settings. It puts the original wording back.
    func testWordingIsStillThereAfterRestarting() {
        app.launchArguments = ["-sampleCalendar"]
        app.launch()
        XCTAssertTrue(app.buttons["Edit Wording"].waitForExistence(timeout: 10))
        app.buttons["Edit Wording"].tap()
        let closing = app.descendants(matching: .any).matching(
            NSPredicate(format: "value == 'Which one works best for you?'")).firstMatch
        XCTAssertTrue(closing.waitForExistence(timeout: 5))
        closing.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)).tap()
        closing.typeText(" Juan")
        expectMessage(containing: "Which one works best for you? Juan")
        capture("wording")

        app.terminate()
        app.launch()
        expectMessage(containing: "Which one works best for you? Juan")
        app.buttons["Edit Wording"].tap()
        tap(app.buttons["Use the Original Wording"])
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["Edit Wording"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["message"].label.contains("Juan"))
    }

    func testWorkingHoursAndIgnoredCalendars() {
        launchSample()
        tap(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Working hours'")).firstMatch)
        XCTAssertTrue(app.switches["Monday"].waitForExistence(timeout: 5))
        capture("hours")
        for day in ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"] {
            XCTAssertTrue(app.switches[day].isHittable, "\(day) is covered by something")
        }
        turnOff(app.switches["Monday"])
        turnOff(app.switches["Friday"])
        app.navigationBars.buttons.firstMatch.tap()
        expectMessage(
            """
            Hi! Here are my next openings:

            Tue, Jan 5: 9 AM, 2 PM, or 4 PM
            Thu, Jan 7: 10 AM, 12 PM, or 3:30 PM

            Which one works best for you?
            """)

        app.buttons["Settings"].tap()
        turnOff(app.switches.matching(NSPredicate(format: "label BEGINSWITH 'Work'")).firstMatch)
        app.navigationBars.buttons.firstMatch.tap()
        // The conference and Tuesday's call were on the work calendar. The dentist wasn't.
        expectMessage(containing: "Tue, Jan 5: 9 AM, 12 PM, or 4 PM\nWed, Jan 6: 9 AM, 1 PM, or 4 PM")
    }

    // MARK: Screenshots

    func testScreensInLightMode() { captureScreens(mode: "light") }

    func testScreensInDarkMode() { captureScreens(mode: "dark") }

    func testTheLargestTextSize() {
        launchSample("-showTextButton", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL")
        XCTAssertTrue(app.staticTexts["message"].waitForExistence(timeout: 10))
        capture("largest-text-1")
        app.swipeUp(velocity: .fast)
        capture("largest-text-2")
        app.swipeUp(velocity: .fast)
        capture("largest-text-3")
        app.swipeUp(velocity: .fast)
        capture("largest-text-4")
        for _ in 0..<5 { app.swipeDown(velocity: .fast) }
        tap(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Working hours'")).firstMatch)
        XCTAssertTrue(app.switches["Monday"].waitForExistence(timeout: 5))
        capture("largest-text-hours")
    }

    private func captureScreens(mode: String) {
        launchSample("-showTextButton", "-\(mode)")
        XCTAssertTrue(app.staticTexts["message"].waitForExistence(timeout: 10))
        capture("\(mode)-message")
        app.swipeUp()
        capture("\(mode)-days")
        app.swipeDown()
        app.buttons["Settings"].tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        capture("\(mode)-settings")
    }

    // MARK: Helpers

    private func launchSample(_ arguments: String...) {
        app.launchArguments = ["-sampleCalendar", "-temporarySettings"] + arguments
        app.launch()
    }

    private func expectMessage(_ text: String, line: UInt = #line) {
        waitForMessage(NSPredicate(format: "label == %@", text), line: line)
    }

    private func expectMessage(containing text: String, line: UInt = #line) {
        waitForMessage(NSPredicate(format: "label CONTAINS %@", text), line: line)
    }

    private func waitForMessage(_ predicate: NSPredicate, line: UInt) {
        let message = app.staticTexts["message"]
        XCTAssertTrue(message.waitForExistence(timeout: 20), "There is no message", line: line)
        let result = XCTWaiter.wait(for: [expectation(for: predicate, evaluatedWith: message)], timeout: 10)
        XCTAssertEqual(result, .completed, "The message is:\n\(message.label)", line: line)
    }

    private enum Edge { case top, bottom }

    /// Scrolls to the element first. The bar at the bottom covers part of the page.
    private func tap(_ element: XCUIElement, towards edge: Edge = .bottom, line: UInt = #line) {
        _ = element.waitForExistence(timeout: 5)
        func isReachable() -> Bool {
            element.exists && element.isHittable && element.frame.maxY < app.frame.height - 110
                && element.frame.minY > 110
        }
        for _ in 0..<8 where !isReachable() {
            let page = app.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: edge == .bottom ? 0.7 : 0.4))
            page.press(forDuration: 0.05, thenDragTo: page.withOffset(CGVector(dx: 0, dy: edge == .bottom ? -220 : 220)))
        }
        XCTAssertTrue(isReachable(), "Can't reach \(element)", line: line)
        element.tap()
    }

    /// The switch is at the end of its row, and tapping the middle of the row doesn't flip it.
    private func turnOff(_ toggle: XCUIElement, line: UInt = #line) {
        for _ in 0..<5 where !(toggle.exists && toggle.isHittable) { app.swipeUp() }
        XCTAssertEqual(toggle.value as? String, "1", line: line)
        let inner = toggle.switches.firstMatch
        (inner.exists ? inner : toggle).tap()
        XCTAssertEqual(toggle.value as? String, "0", line: line)
    }

    private func answerCalendarPrompt(buttonStartingWith text: String, line: UInt = #line) {
        let button = springboard.alerts.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", text)).firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 15), "The permission prompt didn't appear", line: line)
        button.tap()
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
