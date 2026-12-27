import XCTest
@testable import PhotoCleanupCore

final class SessionClockTests: XCTestCase {
    private let start = Date(timeIntervalSince1970: 1_000_000)

    func testFreshClockHasFullDurationAndIsNotRunning() {
        let clock = SessionClock(duration: 300)
        XCTAssertFalse(clock.isRunning)
        XCTAssertEqual(clock.remaining(at: start), 300)
        XCTAssertEqual(clock.fractionElapsed(at: start), 0)
    }

    func testCountsDownWhileRunning() {
        var clock = SessionClock(duration: 300)
        clock.start(at: start)
        XCTAssertTrue(clock.isRunning)
        XCTAssertEqual(clock.remaining(at: start.addingTimeInterval(60)), 240)
        XCTAssertEqual(clock.fractionElapsed(at: start.addingTimeInterval(150)), 0.5)
        XCTAssertFalse(clock.isExpired(at: start.addingTimeInterval(299.9)))
        XCTAssertTrue(clock.isExpired(at: start.addingTimeInterval(300)))
    }

    func testPauseFreezesTheCountdown() {
        var clock = SessionClock(duration: 300)
        clock.start(at: start)
        clock.pause(at: start.addingTimeInterval(100))
        XCTAssertFalse(clock.isRunning)
        // An hour in the background uses no session time.
        XCTAssertEqual(clock.remaining(at: start.addingTimeInterval(3_700)), 200)

        clock.start(at: start.addingTimeInterval(3_700))
        XCTAssertEqual(clock.remaining(at: start.addingTimeInterval(3_750)), 150)
    }

    func testElapsedNeverExceedsDuration() {
        var clock = SessionClock(duration: 300)
        clock.start(at: start)
        XCTAssertEqual(clock.elapsed(at: start.addingTimeInterval(10_000)), 300)
        XCTAssertEqual(clock.remaining(at: start.addingTimeInterval(10_000)), 0)
    }

    func testStartingTwiceAndPausingTwiceAreHarmless() {
        var clock = SessionClock(duration: 300)
        clock.start(at: start)
        clock.start(at: start.addingTimeInterval(50)) // ignored: already running
        XCTAssertEqual(clock.elapsed(at: start.addingTimeInterval(60)), 60)

        clock.pause(at: start.addingTimeInterval(60))
        clock.pause(at: start.addingTimeInterval(90)) // ignored: already paused
        XCTAssertEqual(clock.elapsed(at: start.addingTimeInterval(120)), 60)
    }

    func testClockGoingBackwardsDoesNotAddTime() {
        var clock = SessionClock(duration: 300)
        clock.start(at: start)
        XCTAssertEqual(clock.elapsed(at: start.addingTimeInterval(-30)), 0)
    }

    func testCountdownFormatting() {
        XCTAssertEqual(CountdownFormatter.string(for: 300), "5:00")
        XCTAssertEqual(CountdownFormatter.string(for: 299.2), "5:00")
        XCTAssertEqual(CountdownFormatter.string(for: 299), "4:59")
        XCTAssertEqual(CountdownFormatter.string(for: 65), "1:05")
        XCTAssertEqual(CountdownFormatter.string(for: 10), "0:10")
        XCTAssertEqual(CountdownFormatter.string(for: 0.1), "0:01")
        XCTAssertEqual(CountdownFormatter.string(for: 0), "0:00")
        XCTAssertEqual(CountdownFormatter.string(for: -4), "0:00")
    }
}
