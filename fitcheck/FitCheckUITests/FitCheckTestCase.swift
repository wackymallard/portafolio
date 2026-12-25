import XCTest

@MainActor
class FitCheckTestCase: XCTestCase {
    var app: XCUIApplication!

    override func setUp() async throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-lengthUnit", "inches"]
    }

    var verdict: String {
        let label = app.staticTexts["verdict"].firstMatch
        _ = label.waitForExistence(timeout: 20)
        return label.label
    }

    func openDemo() {
        app.launchArguments.append("-demo")
        app.launch()
    }

    func open(_ name: String) {
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        row.tap()
        XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 20))
    }

    /// Types into a field of the sheet with this title.
    func type(_ text: String, into field: String, on sheet: String) {
        XCTAssertTrue(app.navigationBars[sheet].waitForExistence(timeout: 20), "\(sheet) didn't open")
        // A sheet underneath can have a field with the same name. The one on top comes last.
        let fields = app.textFields.matching(NSPredicate(format: "label == %@", field))
        XCTAssertTrue(fields.firstMatch.waitForExistence(timeout: 20), "No \(field) field on \(sheet)")
        let topmost = fields.element(boundBy: fields.count - 1)
        topmost.tap()
        topmost.typeText(text)
    }

    func save(_ sheet: String) {
        let bar = app.navigationBars[sheet]
        bar.buttons["Save"].tap()
        XCTAssertTrue(bar.waitForNonExistence(timeout: 20), "\(sheet) didn't close")
    }

    func screenshot(_ name: String) {
        // Lets transitions and glass effects settle.
        Thread.sleep(forTimeInterval: 0.8)
        let attachment = XCTAttachment(screenshot: app.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
