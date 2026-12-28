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
        guard owner.keyboards.firstMatch.waitForExistence(timeout: 10) else {
            print("TOURMISS keyboard for", text)
            let field = owner.textViews.firstMatch
            if field.exists { field.typeText(text) }
            return
        }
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

    /// iOS 27 builds automations into the shortcut editor, so the steps differ from iOS 26.
    func testAutomationOnNewIOS() throws {
        guard #available(iOS 27, *) else { throw XCTSkip("Only for iOS 27") }
        prepare()
        dump("c0-start")
        if !tap("Automation", in: .button) {
            tap("Library", in: .button)
            dump("c0-library")
            tap("Automation")
        }
        dump("c1-automation")
        tap("New Automation", "Create Automation", "New Shortcut", "Create Shortcut", "Add", "Create", in: .button)
        dump("c2-new")
        tap("Edit", in: .button)
        dump("c3-edit")
        tap("Automation")
        dump("c4-triggers")
        for _ in 0..<4 where !shortcuts.staticTexts["Message"].isHittable { shortcuts.swipeUp(velocity: .slow) }
        tap("Message", in: .staticText)
        dump("c5-message")
        tap("Sender", in: .button)
        for name in ["Kate Bell", "John Appleseed"] {
            type(name)
            dump("c6-sender-\(name.prefix(4))")
            tap(name)
        }
        dump("c7-senders")
        tap("Done", in: .button)
        dump("c8-trigger")
        if shortcuts.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Configure'")).firstMatch.exists {
            tap("Cancel", in: .button)
            press(shortcuts.buttons.matching(NSPredicate(format: "value == 'Sender'")).firstMatch, in: shortcuts)
            dump("c8-filters")
            tap("Message", in: .button)
            dump("c8-message")
            type("milk")
            dump("c8-typed")
        }
        tap("Expand", in: .button)
        dump("c9-expanded")
        tap("Search", in: .searchField)
        type("Groceries")
        dump("c10-search")
        tap("Add Groceries from a Message")
        dump("c11-action")
        tap("Message", in: .button)
        dump("c12-message")
        chooseInput()
        dump("c14-input")
        tap("play", in: .button)
        sleep(5)
        dump("c14-played")
        dump("c14-played-system", XCUIApplication(bundleIdentifier: "com.apple.springboard"))
        tap("Cancel", in: .button, of: XCUIApplication(bundleIdentifier: "com.apple.springboard"))
        showFrom()
        tap("Back", in: .button)
        dump("c15-saved")
    }

    /// Swipes along the row above the keyboard until Shortcut Input can be tapped.
    private func chooseInput() {
        let choice = shortcuts.buttons["Shortcut Input"].firstMatch
        guard choice.waitForExistence(timeout: 5) else { return print("TOURMISS Shortcut Input") }
        for _ in 0..<8 where choice.exists && choice.frame.midX > 300 {
            let row = shortcuts.coordinate(withNormalizedOffset: .zero)
            row.withOffset(CGVector(dx: 300, dy: choice.frame.midY))
                .press(forDuration: 0.05, thenDragTo: row.withOffset(CGVector(dx: 80, dy: choice.frame.midY)))
            sleep(1)
        }
        print("TOURTAP Shortcut Input", choice.frame)
        press(choice, in: shortcuts)
    }

    /// Opens the action's other fields, whose arrow can sit under the button that removes the action.
    private func showFrom() {
        let arrows = shortcuts.buttons.matching(NSPredicate(format: "label IN {'Expand', 'Show More', 'chevron'}")).allElementsBoundByIndex
        let removes = shortcuts.buttons.matching(NSPredicate(format: "label == 'Remove Action'")).allElementsBoundByIndex.map(\.frame)
        print("TOURTAP arrows", arrows.map(\.frame), removes)
        guard let arrow = arrows.last, !removes.contains(where: { $0.intersects(arrow.frame) }) else { return }
        press(arrow, in: shortcuts)
        dump("e1-from")
        tap("From")
        dump("e2-from-tapped")
    }

    /// The simulator's Messages app comes with two people, and what's sent to one arrives from the other.
    private func receiveMessage() {
        let messages = XCUIApplication(bundleIdentifier: "com.apple.MobileSMS")
        messages.launch()
        sleep(3)
        tap("Continue", "OK", in: .button, of: messages)
        dump("d0-messages", messages)
        // Writing to Kate Bell, the second one, makes it arrive from John Appleseed.
        for person in [1, 0] {
            messages.cells.matching(NSPredicate(format: "label BEGINSWITH '+1'")).allElementsBoundByIndex.map(\.frame).forEach { print("TOURTAP cell", $0) }
            let number = messages.staticTexts[person == 1 ? "+1 (555) 564-8583" : "+1 (888) 555-1212"]
            press(number, in: messages)
            dump("d1-conversation\(person)", messages)
            tap("iMessage", "Text Message", "Message", in: .textField, of: messages)
            type(person == 1 ? "Can you get milk and two loaves of bread?" : "Please buy a dozen eggs", in: messages)
            tap("Send", in: .button, of: messages)
            sleep(12)
            dump("d2-sent\(person)", messages)
            dump("d3-system\(person)", XCUIApplication(bundleIdentifier: "com.apple.springboard"))
            messages.terminate()
            messages.launch()
            sleep(3)
            if messages.buttons["Messages"].exists { tap("Messages", in: .button, of: messages) } else { tap("Back", in: .button, of: messages) }
            dump("d3-inbox\(person)", messages)
        }
        app.activate()
        dump("d4-list", app)
    }

    func testAutomation() throws {
        if #available(iOS 27, *) { throw XCTSkip("Only for iOS 26") }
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
        // A new simulator takes a while to list any actions, even Apple's.
        for attempt in 0..<8 where shortcuts.tables["Empty list"].exists {
            print("TOURTAP waiting for actions", attempt)
            sleep(20)
            guard shortcuts.tables["Empty list"].exists, attempt % 2 == 1 else { continue }
            tap("Done", in: .button)
            tap("When I Get a Message")
        }
        dump("a5-listed")
        tap("Search Actions", "Add Action", "Search")
        type("Groceries")
        dump("a6-search")
        tap("Add Groceries from a Message")
        dump("a7-action")
        tap("Message", in: .button)
        dump("a8-message")
        chooseInput()
        dump("a10-input")
        showFrom()
        tap("Done", in: .button)
        dump("a11-saved")
        receiveMessage()
    }

    func testActionRuns() {
        prepare()
        tap("Library", in: .button)
        dump("b1-library")
        tap("Cart Check", in: .button)
        dump("b2-app")
        tap("Add To Shopping Cart", "Add Groceries", in: .button)
        dump("b2-tapped")
        sleep(5)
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
