import XCTest

final class RoundTapUITests: XCTestCase {
    private let app = XCUIApplication()

    private var start: XCUIElement { app.buttons["Start workout"] }
    private var count: XCUIElement { app.buttons["Count round"] }

    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
    }

    /// Start, count, undo, finish, go back in, finish for real, and find it in History.
    func testAWholeWorkout() {
        launch("--fresh")
        start.tap()
        expect(count, toShow: "0 rounds done")

        tapNextRound()
        expect(count, toShow: "1 round done")
        tapNextRound()
        expect(count, toShow: "2 rounds done")

        app.buttons["Undo"].tap()
        expect(count, toShow: "1 round done")
        tapNextRound()
        expect(count, toShow: "2 rounds done")

        app.buttons["Finish"].tap()
        XCTAssertTrue(split(2).waitForExistence(timeout: 5))
        XCTAssertFalse(split(3).exists)

        app.buttons["Resume"].tap()
        expect(count, toShow: "2 rounds done")
        tapNextRound()
        expect(count, toShow: "3 rounds done")
        app.buttons["Finish"].tap()
        XCTAssertTrue(split(3).waitForExistence(timeout: 5))

        let name = app.textFields["Name this workout"]
        name.tap()
        name.typeText("Fran")
        let isTyped = expectation(for: NSPredicate(format: "value == 'Fran'"), evaluatedWith: name)
        wait(for: [isTyped], timeout: 30)
        // The keyboard has a Done key too.
        app.navigationBars.buttons["Done"].tap()

        XCTAssertTrue(start.waitForExistence(timeout: 5))
        app.buttons["History"].tap()
        let row = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Fran' AND label CONTAINS '3 rounds'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5))
        row.tap()
        XCTAssertTrue(split(3).waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Resume"].exists, "An old workout can't be resumed")
    }

    func testADoubleTapCountsOnce() {
        launch("--fresh")
        start.tap()
        // A freshly started simulator can freeze on the first round, long enough for the two
        // taps of a double tap to be handled more than a second apart.
        tapNextRound()
        expect(count, toShow: "1 round done")
        sleep(2)
        count.doubleTap()
        expect(count, toShow: "2 rounds done")
        sleep(1)
        XCTAssertTrue(value(of: count).hasPrefix("2 rounds done"), value(of: count))
    }

    func testStartingByMistakeLeavesNothingBehind() {
        launch("--fresh")
        start.tap()
        XCTAssertTrue(app.buttons["Cancel"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Undo"].isEnabled)
        app.buttons["Cancel"].tap()
        XCTAssertTrue(start.waitForExistence(timeout: 5))
        app.buttons["History"].tap()
        XCTAssertTrue(app.staticTexts["No Workouts Yet"].waitForExistence(timeout: 5))
        capture("history-empty")
    }

    /// iOS can close the app at any time. The count has to survive, and the clock has to be right.
    func testAWorkoutSurvivesTheAppBeingClosed() throws {
        launch("--fresh", "--demo", "--running")
        expect(count, toShow: "4 rounds done")
        tapNextRound()
        expect(count, toShow: "5 rounds done")
        let before = try elapsedSeconds()

        app.terminate()
        sleep(5)
        launch()
        expect(count, toShow: "5 rounds done")
        XCTAssertGreaterThanOrEqual(try elapsedSeconds(), before + 5, "The clock stopped while the app was closed")
    }

    func testDeletingAWorkout() {
        launch("--fresh", "--demo")
        app.buttons["History"].tap()
        let helen = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Helen'")).firstMatch
        XCTAssertTrue(helen.waitForExistence(timeout: 5))
        helen.swipeLeft()
        app.buttons["Delete"].tap()
        XCTAssertTrue(helen.waitForNonExistence(timeout: 5))
    }

    func testScreens() {
        launch("--fresh", "--demo")
        XCTAssertTrue(start.waitForExistence(timeout: 10))
        capture("ready")
        captureHistory()

        launch("--fresh", "--demo", "--running")
        expect(count, toShow: "4 rounds done")
        capture("running")
        for (color, rounds) in [("blue", 5), ("yellow", 6), ("green", 7)] {
            tapNextRound()
            expect(count, toShow: "\(rounds) rounds done")
            capture("running-\(color)")
        }
    }

    func testLandscape() {
        launch("--fresh", "--demo", "--running")
        expect(count, toShow: "4 rounds done")
        XCUIDevice.shared.orientation = .landscapeLeft
        let isWide = expectation(for: NSPredicate { _, _ in self.app.frame.width > self.app.frame.height }, evaluatedWith: nil)
        wait(for: [isWide], timeout: 10)
        sleep(1)
        XCTAssertTrue(app.buttons["Finish"].isHittable)
        capture("landscape-running")
        XCTAssertGreaterThan(count.frame.width, app.frame.width * 0.55)
        app.buttons["Finish"].tap()
        XCTAssertTrue(split(1).waitForExistence(timeout: 5))
        capture("landscape-finished")
    }

    func testLargestTextSize() {
        let largest = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        launch(["--fresh", "--demo"] + largest)
        XCTAssertTrue(start.waitForExistence(timeout: 10))
        capture("largest-text-ready")
        captureHistory(prefix: "largest-text-")

        launch(["--fresh", "--demo", "--running"] + largest)
        expect(count, toShow: "4 rounds done")
        XCTAssertTrue(app.buttons["Finish"].isHittable)
        capture("largest-text-running")
    }

    /// The one button should be hard to miss, with chalky hands and out of breath.
    func testTheButtonFillsMostOfTheScreen() {
        launch("--fresh", "--demo", "--running")
        expect(count, toShow: "4 rounds done")
        let screen = app.frame
        XCTAssertGreaterThan(count.frame.width * count.frame.height, screen.width * screen.height * 0.6)
    }

    /// The color says that a tap counted, so it can't fade from one to the next.
    func testTheButtonChangesColorAtOnce() {
        launch("--fresh", "--demo", "--running")
        expect(count, toShow: "4 rounds done")
        let frame = count.frame
        let edge = CGPoint(x: frame.minX + 10, y: frame.midY)

        let red = hue(at: edge)
        tapNextRound()
        let rightAfter = (0..<10).map { _ in hue(at: edge) }
        expect(count, toShow: "5 rounds done")
        let blue = hue(at: edge)

        XCTAssertGreaterThan(distance(red, blue), 0.2)
        for hue in rightAfter {
            XCTAssertLessThan(min(distance(hue, red), distance(hue, blue)), 0.03, "Caught between two colors: \(rightAfter)")
        }
    }

    // MARK: Helpers

    /// The hue on screen, from 0 to 1. It isn't changed by the button darkening while it's pressed.
    private func hue(at point: CGPoint) -> CGFloat {
        let image = XCUIScreen.main.screenshot().image
        let pixel = image.cgImage!.cropping(
            to: CGRect(x: point.x * image.scale, y: point.y * image.scale, width: 1, height: 1))!
        var bytes = [UInt8](repeating: 0, count: 4)
        let context = CGContext(
            data: &bytes, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        context.draw(pixel, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        var hue: CGFloat = 0
        UIColor(
            red: CGFloat(bytes[0]) / 255, green: CGFloat(bytes[1]) / 255, blue: CGFloat(bytes[2]) / 255, alpha: 1
        ).getHue(&hue, saturation: nil, brightness: nil, alpha: nil)
        return hue
    }

    /// Hues go around in a circle, so 0.99 is close to 0.01.
    private func distance(_ a: CGFloat, _ b: CGFloat) -> CGFloat {
        min(abs(a - b), 1 - abs(a - b))
    }

    private func launch(_ arguments: String...) { launch(arguments) }

    private func launch(_ arguments: [String]) {
        app.launchArguments = ["--test"] + arguments
        app.launch()
    }

    private func captureHistory(prefix: String = "") {
        app.buttons["History"].tap()
        let nancy = app.buttons.matching(NSPredicate(format: "label CONTAINS 'Nancy'")).firstMatch
        XCTAssertTrue(nancy.waitForExistence(timeout: 5))
        sleep(1)
        capture("\(prefix)history")
        nancy.tap()
        XCTAssertTrue(app.textFields["Name this workout"].waitForExistence(timeout: 5))
        sleep(1)
        capture("\(prefix)workout")
        // At the largest text size the splits start below the bottom of the screen.
        for _ in 0..<4 where !split(1).exists { app.swipeUp() }
        XCTAssertTrue(split(1).exists)
        capture("\(prefix)splits")
    }

    /// Waits first, because taps within a second of the last one are ignored on purpose.
    private func tapNextRound() {
        usleep(1_300_000)
        count.tap()
    }

    private func split(_ round: Int) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Round \(round)")).firstMatch
    }

    private func value(of element: XCUIElement) -> String { element.value as? String ?? "" }

    private func expect(_ element: XCUIElement, toShow text: String, line: UInt = #line) {
        let isShown = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "value BEGINSWITH %@", text), object: element)
        let result = XCTWaiter.wait(for: [isShown], timeout: 10)
        XCTAssertEqual(result, .completed, "Expected \(text), found \(value(of: element))", line: line)
    }

    /// Reads "5 rounds done, 10 minutes 6 seconds".
    private func elapsedSeconds() throws -> Int {
        let text = value(of: count)
        let time = try XCTUnwrap(text.components(separatedBy: "done, ").last).split(separator: " ")
        var seconds = 0
        for (number, unit) in zip(time, time.dropFirst()) {
            guard let number = Int(number) else { continue }
            seconds += number * (unit.hasPrefix("hour") ? 3600 : unit.hasPrefix("minute") ? 60 : 1)
        }
        return seconds
    }

    private func capture(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
