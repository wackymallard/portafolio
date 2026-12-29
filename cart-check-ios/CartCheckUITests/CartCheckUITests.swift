import XCTest

final class CartCheckUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
    }

    /// The point of the app: copy a message, paste it, check it, shop.
    func testPastingAMessageMakesAChecklist() {
        UIPasteboard.general.string = "Hey can you grab milk, a dozen eggs and 2 loaves of bread on your way home? Oh and pick up the balloons. Thanks!"
        launch()
        XCTAssertTrue(app.staticTexts["Nothing to buy"].waitForExistence(timeout: 10))
        capture("empty")
        app.buttons["Paste"].tap()

        let add = app.buttons["Add 3 Items"]
        XCTAssertTrue(add.waitForExistence(timeout: 10))
        XCTAssertFalse(found("Balloons").isSelected)
        capture("review")
        // The balloons turn out to be wanted after all.
        found("Balloons").tap()
        let sender = app.textFields["Name (optional)"]
        sender.tap()
        // No return key: a tap while the keyboard closes can land on the keyboard.
        sender.typeText("Ana")
        app.buttons["Add 4 Items"].tap()

        XCTAssertTrue(item("Bread, 2 loaves, for Ana").waitForExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Added 4 items"].exists)
        capture("added")

        item("Milk, for Ana").tap()
        XCTAssertTrue(app.staticTexts["1 of 4 in the cart"].waitForExistence(timeout: 5))
        XCTAssertEqual(item("Milk, for Ana").value as? String, "In the cart")
        for name in ["Eggs, 1 dozen, for Ana", "Bread, 2 loaves, for Ana", "Balloons, for Ana"] { item(name).tap() }
        XCTAssertTrue(app.staticTexts["You've got everything"].waitForExistence(timeout: 5))
        capture("everything")
        app.buttons["Clear List"].tap()
        XCTAssertTrue(app.staticTexts["Nothing to buy"].waitForExistence(timeout: 5))
        app.buttons["Undo"].tap()
        XCTAssertTrue(app.staticTexts["You've got everything"].waitForExistence(timeout: 5))
    }

    func testAWaitingMessageCanBeChecked() {
        launch("-sampleList")
        app.staticTexts["Can you pick up the balloons on your way home?"].tap()
        XCTAssertTrue(found("Balloons").waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Add Items"].isEnabled)
        found("Balloons").tap()
        capture("waiting-message")
        app.buttons["Add 1 Item"].tap()
        XCTAssertTrue(app.staticTexts["Messages to Check"].waitForNonExistence(timeout: 5))
        let balloons = item("Balloons, for Ana")
        XCTAssertTrue(scroll(to: balloons))
    }

    func testTypingEditingAndDeleting() {
        launch()
        let field = app.textFields["Add an item"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText("2 za'atar and milk\n")
        let zaatar = item("Za'atar, 2")
        XCTAssertTrue(zaatar.waitForExistence(timeout: 5))
        XCTAssertTrue(item("Milk").exists)

        zaatar.press(forDuration: 1.2)
        app.buttons["Edit"].tap()
        let amount = app.textFields["Such as 2 lb (optional)"]
        XCTAssertTrue(amount.waitForExistence(timeout: 5))
        capture("editor")
        amount.tap()
        amount.typeText(" jars")
        XCTAssertEqual(amount.value as? String, "2 jars")
        app.buttons["Save"].tap()
        let changed = item("Za'atar, 2 jars")
        XCTAssertTrue(changed.waitForExistence(timeout: 5))

        changed.swipeLeft()
        app.buttons["Delete"].tap()
        XCTAssertTrue(changed.waitForNonExistence(timeout: 5))
        app.buttons["Undo"].tap()
        XCTAssertTrue(changed.waitForExistence(timeout: 5))
    }

    func testScreensInLightMode() { captureScreens("light") }

    func testScreensInDarkMode() { captureScreens("dark", "-dark") }

    func testScreensAtTheLargestTextSize() {
        captureScreens("largest-text", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL")
    }

    // MARK: Helpers

    private func captureScreens(_ name: String, _ options: String...) {
        launch(["-sampleList"] + options)
        XCTAssertTrue(app.staticTexts["Messages to Check"].waitForExistence(timeout: 10))
        capture("\(name)-list")
        app.swipeUp()
        capture("\(name)-list-end")
        app.buttons["More"].tap()
        app.buttons["Add Messages Automatically"].tap()
        XCTAssertTrue(app.buttons["Done"].waitForExistence(timeout: 5))
        capture("\(name)-guide")
    }

    private func item(_ label: String) -> XCUIElement { app.buttons[label] }

    /// A row in the review, whose label also names the aisle.
    private func found(_ name: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
    }

    private func scroll(to element: XCUIElement) -> Bool {
        _ = element.waitForExistence(timeout: 3)
        for _ in 0..<6 where !(element.exists && element.isHittable) { app.swipeUp() }
        return element.exists && element.isHittable
    }

    private func launch(_ arguments: String...) { launch(arguments) }

    private func launch(_ arguments: [String]) {
        app.launchArguments = ["-temporaryData"] + arguments
        app.launch()
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
