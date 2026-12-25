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
        let label = app.descendants(matching: .any)["verdict"].firstMatch
        _ = label.waitForExistence(timeout: 5)
        return label.label
    }

    func openDemo() {
        app.launchArguments.append("-demo")
        app.launch()
    }

    func open(_ name: String) {
        let row = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        XCTAssertTrue(app.navigationBars[name].waitForExistence(timeout: 5))
    }

    func type(_ text: String, into field: String) {
        let field = app.textFields[field].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(text)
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
