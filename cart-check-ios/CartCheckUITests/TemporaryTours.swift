import XCTest

/// TEMPORARY: walks through the Shortcuts app to check the guide's steps and the action itself.
final class TemporaryTours: XCTestCase {
    private let app = XCUIApplication()
    private let shortcuts = XCUIApplication(bundleIdentifier: "com.apple.shortcuts")

    private func dump(_ name: String, _ of: XCUIApplication? = nil) {
        sleep(3)
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        let labels = (of ?? shortcuts).debugDescription.split(separator: "\n").filter { $0.contains("label:") || $0.contains("placeholder") || $0.contains("value:") }
        print("TOUR \(name)\n\(labels.map { $0.trimmingCharacters(in: .whitespaces) }.joined(separator: "\n"))\nTOUREND")
    }

    @discardableResult
    private func tap(_ labels: String..., in type: XCUIElement.ElementType = .any) -> Bool {
        for label in labels {
            let element = shortcuts.descendants(matching: type).matching(NSPredicate(format: "label BEGINSWITH[c] %@ OR placeholderValue BEGINSWITH[c] %@", label, label)).firstMatch
            guard element.waitForExistence(timeout: 4) else { continue }
            print("TOURTAP", label, element.frame, element.isHittable)
            if element.isHittable { element.tap() } else { element.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
            return true
        }
        print("TOURMISS", labels)
        return false
    }

    private func type(_ text: String) {
        guard shortcuts.keyboards.firstMatch.waitForExistence(timeout: 5) else { return print("TOURMISS keyboard for", text) }
        // The tip that covers the keyboard the first time it appears.
        let tip = shortcuts.buttons["Continue"]
        if tip.waitForExistence(timeout: 2) { tip.tap() }
        sleep(1)
        shortcuts.typeText(text)
    }

    /// Starts the app once so that iOS knows its action, then quits it, so the action has to start it again.
    private func prepare() {
        app.launch()
        sleep(3)
        app.terminate()
        shortcuts.launch()
        sleep(4)
        tap("Continue", in: .button)
    }

    func testAutomation() {
        prepare()
        tap("Automation", in: .button)
        dump("a0-automation")
        tap("New Automation", in: .button)
        sleep(2)
        for _ in 0..<4 where !shortcuts.staticTexts["Message"].isHittable { shortcuts.swipeUp(velocity: .slow) }
        shortcuts.staticTexts["Message"].tap()
        dump("a1-message")
        tap("Message Contains", in: .any)
        type("milk")
        dump("a2-contains")
        shortcuts.alerts.buttons["Done"].tap()
        sleep(2)
        tap("Run Immediately")
        dump("a3-immediately")
        tap("Next", in: .button)
        dump("a4-next")
        tap("Create New Shortcut", "New Blank Automation", "New Shortcut", "Blank")
        dump("a5-new")
        tap("Search Actions", "Add Action", "Search")
        type("Groceries")
        dump("a6-search")
        tap("Add Groceries from a Message")
        dump("a7-action")
        tap("Message", in: .button)
        dump("a8-message")
        if !tap("Shortcut Input") {
            tap("Select Variable")
            dump("a9-variables")
            tap("Shortcut Input")
        }
        dump("a10-input")
    }

    func testRunningTheAction() {
        prepare()
        tap("Library", in: .button)
        dump("b1-library")
        tap("Cart Check", in: .button)
        dump("b2-app")
        tap("Add Groceries")
        dump("b2-run")
        type("milk and two loaves of bread")
        dump("b3-typed")
        tap("Done", in: .button)
        dump("b4-done")
        XCTAssertNotEqual(app.state, .runningForeground, "The action works without opening the app")
        app.activate()
        dump("b5-list", app)
    }
}
