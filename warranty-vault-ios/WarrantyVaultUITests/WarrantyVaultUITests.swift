import XCTest

final class WarrantyVaultUITests: XCTestCase {
    private let app = XCUIApplication()
    private let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    override func setUp() {
        continueAfterFailure = false
        // Left alone, a late permission alert is dismissed with "Don't Allow", which would
        // turn reminders off for every test after it.
        addUIInterruptionMonitor(withDescription: "Notifications") { alert in
            let allow = alert.buttons["Allow"]
            guard allow.exists else { return false }
            allow.tap()
            return true
        }
    }

    /// The point of the app: scan a receipt, check what was read, save it. The simulator's
    /// sample receipt goes through the same text recognition as a real one.
    func testScanningAReceiptFillsInTheForm() {
        launch()
        capture("empty")
        app.buttons["Scan a Receipt"].tap()
        checkFormMatchesSampleReceipt()
        capture("scanned")
        app.swipeUp()
        capture("scanned-details")
        app.buttons["Save"].tap()
        allowNotificationsIfAsked()

        let row = app.staticTexts["Sony WH1000XM5 BLK"]
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        let receipt = app.buttons["View receipt"]
        XCTAssertTrue(receipt.waitForExistence(timeout: 5))
        capture("scanned-item")

        // The same receipt can cover a second item.
        app.buttons["Add Another Item from This Receipt"].tap()
        let cable = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'USB-C'")).firstMatch
        XCTAssertTrue(cable.waitForExistence(timeout: 5))
        capture("second-item")
        cable.tap()
        app.buttons["Save"].tap()
        XCTAssertTrue(receipt.waitForExistence(timeout: 5))

        receipt.tap()
        sleep(3)
        capture("receipt-full-screen")
    }

    func testImportedPDFIsReadToo() {
        launch("-scanPDF")
        app.buttons["Scan a Receipt"].tap()
        checkFormMatchesSampleReceipt()
    }

    func testChoosingAPhotoOpensTheForm() {
        launch()
        app.buttons["Add Another Way"].tap()
        app.buttons["Choose Photo"].tap()
        let photo = app.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch
        XCTAssertTrue(photo.waitForExistence(timeout: 30))
        // The picker runs outside the app, so its photos can only be tapped by position.
        photo.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        app.buttons["Add"].tap()
        XCTAssertTrue(app.navigationBars["New Item"].waitForExistence(timeout: 20))
        // The simulator's photos are of flowers and waterfalls, so there's nothing to read.
        let nothing = app.staticTexts["Nothing could be read from this receipt. Fill in the details below."]
        XCTAssertTrue(nothing.waitForExistence(timeout: 180))
        XCTAssertTrue(app.buttons["Remove page"].exists)
        capture("photo-chosen")
    }

    func testAReceiptThatNeverLoadsCanBeStopped() {
        launch("-scanNeverLoads")
        app.buttons["Scan a Receipt"].tap()
        let stop = app.buttons["Stop"]
        XCTAssertTrue(stop.waitForExistence(timeout: 10))
        let name = app.textFields["Name"]
        name.tap()
        name.typeText("Kettle")
        XCTAssertFalse(app.buttons["Save"].isEnabled)
        stop.tap()
        XCTAssertTrue(stop.waitForNonExistence(timeout: 5))
        app.buttons["Save"].tap()
        allowNotificationsIfAsked()
        XCTAssertTrue(app.staticTexts["Kettle"].waitForExistence(timeout: 5))
    }

    func testAddingEditingAndDeletingByHand() {
        launch("-sampleVault")
        app.buttons["Add Another Way"].tap()
        app.buttons["Enter by Hand"].tap()
        let name = app.textFields["Name"]
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText("Garden hose")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Warranty'")).firstMatch.tap()
        app.buttons["Lifetime"].tap()
        XCTAssertTrue(app.staticTexts["Covered for life."].waitForExistence(timeout: 5))
        app.buttons["Save"].tap()
        allowNotificationsIfAsked()

        search(for: "garden")
        let row = app.staticTexts["Garden hose"]
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        XCTAssertFalse(app.staticTexts["Air fryer"].exists)
        row.tap()
        XCTAssertTrue(app.staticTexts["Covered for life, This warranty doesn't end."].waitForExistence(timeout: 5))

        app.buttons["Edit"].tap()
        XCTAssertTrue(name.waitForExistence(timeout: 5))
        name.tap()
        name.typeText(" 25m")
        app.buttons["Save"].tap()
        XCTAssertTrue(app.navigationBars["Garden hose 25m"].waitForExistence(timeout: 5))

        let delete = app.buttons["Delete Item"]
        XCTAssertTrue(scroll(to: delete))
        delete.tap()
        app.alerts.buttons["Delete"].tap()
        XCTAssertTrue(app.navigationBars["Garden hose 25m"].waitForNonExistence(timeout: 5))
        XCTAssertTrue(app.staticTexts["Garden hose 25m"].waitForNonExistence(timeout: 5))
    }

    /// A real notification arrives while the app is in the background, and tapping it opens the item.
    func testReminderArrivesAndOpensTheItem() throws {
        let calendar = Calendar.current
        let due = calendar.dateInterval(of: .minute, for: Date().addingTimeInterval(180))!.start
        try XCTSkipIf(!calendar.isDateInToday(due), "Too close to midnight for a reminder later today")
        let reminderMinutes = calendar.component(.hour, from: due) * 60 + calendar.component(.minute, from: due)

        launch("-endsTomorrow", "-leadDays", "1", "-reminderMinutes", String(reminderMinutes))
        XCTAssertTrue(app.staticTexts["Air fryer"].waitForExistence(timeout: 10))
        let turnOn = app.buttons["Turn On Reminders"]
        if turnOn.waitForExistence(timeout: 3) { turnOn.tap() }
        allowNotificationsIfAsked()
        XCTAssertTrue(turnOn.waitForNonExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Open Settings"].exists, "Notifications were refused earlier in this run")

        XCUIDevice.shared.press(.home)
        // Searching the Home Screen again and again until then can time out on a slow Mac.
        Thread.sleep(until: due)
        let reminder = springboard.descendants(matching: .any)
            .matching(NSPredicate(format: "label CONTAINS 'The warranty ends in 1 day'")).firstMatch
        XCTAssertTrue(reminder.waitForExistence(timeout: 60), "The reminder never arrived")
        capture("reminder")
        reminder.tap()
        XCTAssertTrue(app.navigationBars["Air fryer"].waitForExistence(timeout: 30))
        capture("reminder-opened")
    }

    func testScreensInLightMode() { captureScreens(name: "light") }

    func testScreensInDarkMode() { captureScreens(name: "dark", options: ["-dark"]) }

    func testVaultAtTheLargestTextSize() {
        launch("-sampleVault", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL")
        XCTAssertTrue(app.staticTexts["Sony WH-1000XM5"].waitForExistence(timeout: 10))
        capture("largest-text-vault")
        app.staticTexts["Sony WH-1000XM5"].tap()
        XCTAssertTrue(app.buttons["Edit"].waitForExistence(timeout: 5))
        capture("largest-text-item")
        app.buttons["Edit"].tap()
        XCTAssertTrue(app.textFields["Name"].waitForExistence(timeout: 5))
        app.swipeUp()
        capture("largest-text-form")
    }

    // MARK: Helpers

    private func checkFormMatchesSampleReceipt() {
        XCTAssertTrue(
            app.staticTexts["Filled in from the receipt. Check the details before you save."].waitForExistence(timeout: 60))
        XCTAssertEqual(app.textFields["Name"].value as? String, "Sony WH1000XM5 BLK")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label CONTAINS '2 years'")).firstMatch.exists)
        let end = Calendar.current.date(
            byAdding: .year, value: 2, to: Calendar.current.date(byAdding: .day, value: -12, to: Date())!)!
        let expected = "Covered until \(end.formatted(.dateTime.month(.wide).day().year()))."
        XCTAssertTrue(app.staticTexts[expected].exists, "Expected \"\(expected)\"")
        XCTAssertTrue(scroll(to: app.textFields["Serial number"]))
        XCTAssertEqual(app.textFields["Store"].value as? String, "Northgate Electronics")
        XCTAssertEqual(app.textFields["Price"].value as? String, "348.00")
        XCTAssertEqual(app.textFields["Serial number"].value as? String, "5021873DE")
        app.swipeDown()
    }

    private func captureScreens(name: String, options: [String] = []) {
        launch(["-sampleVault"] + options)
        let item = app.staticTexts["Sony WH-1000XM5"]
        XCTAssertTrue(item.waitForExistence(timeout: 10))
        capture("\(name)-vault")
        item.tap()
        XCTAssertTrue(app.buttons["View receipt"].waitForExistence(timeout: 5))
        sleep(1)
        capture("\(name)-item")
        app.navigationBars.buttons.element(boundBy: 0).tap()
        app.buttons["Settings"].tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
        capture("\(name)-settings")
        app.buttons["Done"].tap()
        app.buttons["Scan Receipt"].tap()
        XCTAssertTrue(app.buttons["Remove page"].waitForExistence(timeout: 60))
        sleep(3)
        capture("\(name)-form")
    }

    private func launch(_ arguments: String...) { launch(arguments) }

    private func launch(_ arguments: [String]) {
        app.launchArguments = ["-temporaryData"] + arguments
        app.launch()
    }

    private func search(for text: String) {
        let field = app.searchFields.firstMatch
        if !field.waitForExistence(timeout: 3) { app.swipeDown() }
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(text)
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
        if allow.waitForExistence(timeout: 15) { allow.tap() }
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
