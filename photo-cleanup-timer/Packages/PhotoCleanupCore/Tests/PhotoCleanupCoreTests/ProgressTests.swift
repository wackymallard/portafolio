import XCTest
@testable import PhotoCleanupCore

final class ProgressTests: XCTestCase {
    private func summary(_ ids: [String], deleted: Int = 0, bytes: Int64 = 0, seconds: TimeInterval = 300) -> SessionSummary {
        SessionSummary(reviewedPhotoIDs: ids, deletedCount: deleted, bytesCleared: bytes, duration: seconds)
    }

    func testRecordingASessionAddsUpTheTotals() {
        var progress = ProgressSnapshot()
        progress.recordSession(summary(["a", "b", "c"], deleted: 2, bytes: 5_000_000), on: date(2026, 12, 1), calendar: utcCalendar)
        progress.recordSession(summary(["d"], deleted: 1, bytes: 1_000, seconds: 120), on: date(2026, 12, 1), calendar: utcCalendar)

        XCTAssertEqual(progress.reviewedPhotoIDs, ["a", "b", "c", "d"])
        XCTAssertEqual(progress.photosReviewed, 4)
        XCTAssertEqual(progress.photosDeleted, 3)
        XCTAssertEqual(progress.bytesCleared, 5_001_000)
        XCTAssertEqual(progress.secondsSpent, 420)
        XCTAssertEqual(progress.sessionsCompleted, 2)
    }

    func testStreakGrowsOnConsecutiveDaysAndNotTwiceInOneDay() {
        var progress = ProgressSnapshot()
        progress.recordSession(summary(["a"]), on: date(2026, 12, 1, hour: 23), calendar: utcCalendar)
        XCTAssertEqual(progress.currentStreak, 1)

        progress.recordSession(summary(["b"]), on: date(2026, 12, 1, hour: 23), calendar: utcCalendar)
        XCTAssertEqual(progress.currentStreak, 1, "Two sessions on one day count once")

        progress.recordSession(summary(["c"]), on: date(2026, 12, 2, hour: 0), calendar: utcCalendar)
        progress.recordSession(summary(["d"]), on: date(2026, 12, 3), calendar: utcCalendar)
        XCTAssertEqual(progress.currentStreak, 3)
        XCTAssertEqual(progress.longestStreak, 3)
    }

    func testStreakCrossesMonthAndYearBoundaries() {
        var progress = ProgressSnapshot()
        progress.recordSession(summary(["a"]), on: date(2026, 12, 31), calendar: utcCalendar)
        progress.recordSession(summary(["b"]), on: date(2027, 1, 1), calendar: utcCalendar)
        XCTAssertEqual(progress.currentStreak, 2)
    }

    func testMissingADayStartsTheStreakOverButKeepsTheLongest() {
        var progress = ProgressSnapshot()
        for day in 1...4 {
            progress.recordSession(summary(["d\(day)"]), on: date(2026, 12, day), calendar: utcCalendar)
        }
        progress.recordSession(summary(["late"]), on: date(2026, 12, 9), calendar: utcCalendar)
        XCTAssertEqual(progress.currentStreak, 1)
        XCTAssertEqual(progress.longestStreak, 4)
    }

    func testDisplayedStreakSurvivesUntilTheEndOfTheNextDay() {
        var progress = ProgressSnapshot()
        XCTAssertEqual(progress.streak(asOf: date(2026, 12, 1), calendar: utcCalendar), 0)

        progress.recordSession(summary(["a"]), on: date(2026, 12, 1), calendar: utcCalendar)
        progress.recordSession(summary(["b"]), on: date(2026, 12, 2), calendar: utcCalendar)
        XCTAssertEqual(progress.streak(asOf: date(2026, 12, 2), calendar: utcCalendar), 2)
        XCTAssertEqual(progress.streak(asOf: date(2026, 12, 3, hour: 23), calendar: utcCalendar), 2, "Still time to keep it going today")
        XCTAssertEqual(progress.streak(asOf: date(2026, 12, 4), calendar: utcCalendar), 0)
    }

    func testCalendarDayArithmeticAndOrdering() {
        let leapDay = CalendarDay(year: 2028, month: 2, day: 29)
        XCTAssertEqual(leapDay.adding(days: 1, calendar: utcCalendar), CalendarDay(year: 2028, month: 3, day: 1))
        XCTAssertEqual(leapDay.adding(days: -1, calendar: utcCalendar), CalendarDay(year: 2028, month: 2, day: 28))
        XCTAssertLessThan(CalendarDay(year: 2026, month: 12, day: 31), CalendarDay(year: 2027, month: 1, day: 1))
        XCTAssertEqual(CalendarDay(date(2026, 7, 4), calendar: utcCalendar), CalendarDay(year: 2026, month: 7, day: 4))
    }

    func testSnapshotRoundTripsThroughAFile() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let persistence = FileProgressPersistence(fileURL: folder.appendingPathComponent("nested/progress.json"))

        XCTAssertNil(try persistence.load(), "No file yet")

        var progress = ProgressSnapshot()
        progress.recordSession(summary(["a", "b"], deleted: 1, bytes: 42), on: date(2026, 12, 19), calendar: utcCalendar)
        try persistence.save(progress)
        XCTAssertEqual(try persistence.load(), progress)
    }

    func testOlderSaveFilesWithMissingFieldsStillLoad() throws {
        let json = #"{"reviewedPhotoIDs":["x","y"],"sessionsCompleted":2}"#
        let progress = try JSONDecoder().decode(ProgressSnapshot.self, from: Data(json.utf8))
        XCTAssertEqual(progress.reviewedPhotoIDs, ["x", "y"])
        XCTAssertEqual(progress.sessionsCompleted, 2)
        XCTAssertEqual(progress.photosDeleted, 0)
        XCTAssertNil(progress.lastSessionDay)
    }

    func testInMemoryPersistence() throws {
        let persistence = InMemoryProgressPersistence()
        XCTAssertNil(try persistence.load())
        var progress = ProgressSnapshot()
        progress.sessionsCompleted = 5
        try persistence.save(progress)
        XCTAssertEqual(try persistence.load()?.sessionsCompleted, 5)
    }
}
