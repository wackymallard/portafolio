import XCTest

final class ReturnFlowTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-demoData", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
    }

    func testScanSaveAndMarkReturned() {
        XCTAssertTrue(app.navigationBars["Returns"].waitForExistence(timeout: 30))
        capture("1-list")

        // Scan the sample receipt, and check that the form is filled in from it.
        app.buttons["Add"].tap()
        app.buttons["Scan Sample Receipt"].tap()
        let store = app.textFields["storeField"]
        XCTAssertTrue(store.waitForExistence(timeout: 60))
        XCTAssertEqual(store.value as? String, "Northside Outfitters")
        XCTAssertTrue(app.staticTexts["Your receipt gives you 45 days."].exists)
        capture("2-editor")

        app.buttons["Save"].tap()
        let allow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        if allow.waitForExistence(timeout: 10) { allow.tap() }

        // Open it and mark it returned.
        let row = app.staticTexts["Northside Outfitters"].firstMatch
        XCTAssertTrue(scroll(to: row))
        row.tap()
        XCTAssertTrue(app.staticTexts["42 days left"].waitForExistence(timeout: 10) || app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH '42 days left'")).firstMatch.exists)
        capture("3-detail")
        let returned = app.buttons["Mark as Returned"]
        XCTAssertTrue(scroll(to: returned))
        returned.tap()
        XCTAssertTrue(app.buttons["Move Back to Returns"].waitForExistence(timeout: 10))
    }

    func testDeleteFromDetail() {
        let row = app.staticTexts["Best Buy"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30))
        row.tap()
        let delete = app.buttons["Delete"]
        XCTAssertTrue(scroll(to: delete))
        delete.tap()
        let confirm = app.buttons["Delete Receipt"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10))
        confirm.tap()
        XCTAssertTrue(app.navigationBars["Returns"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["Zara"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.staticTexts["Best Buy"].exists)
    }

    func testSettings() {
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 30))
        app.buttons["Settings"].tap()
        XCTAssertTrue(app.switches["7 days before"].waitForExistence(timeout: 10))
        capture("4-settings")
        app.buttons["Done"].tap()
        XCTAssertTrue(app.navigationBars["Returns"].waitForExistence(timeout: 10))
    }

    private func scroll(to element: XCUIElement) -> Bool {
        _ = element.waitForExistence(timeout: 5)
        for _ in 0..<5 where !(element.exists && element.isHittable) { app.swipeUp() }
        return element.exists && element.isHittable
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
