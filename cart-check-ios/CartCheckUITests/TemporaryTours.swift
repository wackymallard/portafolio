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

    private func press(_ element: XCUIElement, in owner: XCUIApplication) {
        let frame = element.frame
        owner.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY)).tap()
    }

    /// Taps the last match that can be tapped, because screens underneath are listed first.
    @discardableResult
    private func tap(_ labels: String..., in type: XCUIElement.ElementType = .any, of owner: XCUIApplication? = nil) -> Bool {
        let owner = owner ?? shortcuts
        for label in labels {
            let matches = owner.descendants(matching: type)
                .matching(NSPredicate(format: "label BEGINSWITH[c] %@ OR placeholderValue BEGINSWITH[c] %@", label, label))
            guard matches.firstMatch.waitForExistence(timeout: 5) else { continue }
            let all = matches.allElementsBoundByIndex
            let element = all.last { $0.isHittable } ?? all.last!
            print("TOURTAP", label, element.frame, element.isHittable, all.count)
            press(element, in: owner)
            sleep(1)
            return true
        }
        print("TOURMISS", labels)
        return false
    }

    private func type(_ text: String, in owner: XCUIApplication? = nil) {
        let owner = owner ?? shortcuts
        guard owner.keyboards.firstMatch.waitForExistence(timeout: 10) else { return print("TOURMISS keyboard for", text) }
        // The tip that covers the keyboard the first time it appears.
        let tip = owner.buttons["Continue"]
        if tip.waitForExistence(timeout: 2) { press(tip, in: owner) }
        sleep(1)
        owner.typeText(text)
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
        press(shortcuts.alerts.buttons["Done"], in: shortcuts)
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
        // The system asks for what's missing.
        let system = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        type("milk and two loaves of bread", in: system)
        dump("b3-typed", system)
        tap("Done", in: .button, of: system)
        dump("b4-done", system)
        XCTAssertNotEqual(app.state, .runningForeground, "The action works without opening the app")
        app.activate()
        dump("b5-list", app)
    }
}
