import XCTest
@testable import PhotoCleanupCore

final class ReviewQueueBuilderTests: XCTestCase {
    private let builder = ReviewQueueBuilder(calendar: utcCalendar)
    private let now = date(2026, 12, 19)

    func testOldestFirstSortsByDateAndPutsUndatedPhotosLast() {
        let items = [
            PhotoItem(id: "new", creationDate: date(2024, 1, 1)),
            PhotoItem(id: "undated", creationDate: nil),
            PhotoItem(id: "old", creationDate: date(2012, 5, 5)),
            PhotoItem(id: "mid-b", creationDate: date(2018, 3, 3)),
            PhotoItem(id: "mid-a", creationDate: date(2018, 3, 3)),
        ]
        let queue = builder.build(from: items, mode: .oldestFirst, excluding: [], now: now, limit: 10)
        XCTAssertEqual(queue.map(\.id), ["old", "mid-a", "mid-b", "new", "undated"])
    }

    func testSkipsReviewedPhotosAndRespectsTheLimit() {
        let items = (1...10).map { PhotoItem(id: "p\($0)", creationDate: date(2010 + $0, 1, 1)) }
        let queue = builder.build(from: items, mode: .oldestFirst, excluding: ["p1", "p3"], now: now, limit: 3)
        XCTAssertEqual(queue.map(\.id), ["p2", "p4", "p5"])
    }

    func testZeroLimitGivesAnEmptyQueue() {
        let items = [PhotoItem(id: "a", creationDate: date(2010, 1, 1))]
        XCTAssertTrue(builder.build(from: items, mode: .oldestFirst, excluding: [], now: now, limit: 0).isEmpty)
    }

    func testThisWeekInPastYearsMatchesAroundTodaysDateInEarlierYears() {
        let items = [
            PhotoItem(id: "exact-2019", creationDate: date(2019, 12, 19)),
            PhotoItem(id: "three-days-before-2015", creationDate: date(2015, 12, 16)),
            PhotoItem(id: "three-days-after-2021", creationDate: date(2021, 12, 22)),
            PhotoItem(id: "four-days-off-2020", creationDate: date(2020, 12, 23)),
            PhotoItem(id: "this-year", creationDate: date(2026, 12, 18)),
            PhotoItem(id: "summer-2019", creationDate: date(2019, 7, 1)),
            PhotoItem(id: "undated", creationDate: nil),
        ]
        let queue = builder.build(from: items, mode: .thisWeekInPastYears, excluding: [], now: now, limit: 10)
        XCTAssertEqual(queue.map(\.id), ["three-days-before-2015", "exact-2019", "three-days-after-2021"])
    }

    func testThisWeekInPastYearsWorksAcrossNewYear() {
        let newYearsDay = date(2027, 1, 1)
        let items = [
            PhotoItem(id: "dec-30-2024", creationDate: date(2024, 12, 30)),
            PhotoItem(id: "jan-3-2020", creationDate: date(2020, 1, 3)),
            PhotoItem(id: "dec-30-2026-last-week", creationDate: date(2026, 12, 30)),
            PhotoItem(id: "jan-1-2027-today", creationDate: date(2027, 1, 1)),
        ]
        let queue = builder.build(from: items, mode: .thisWeekInPastYears, excluding: [], now: newYearsDay, limit: 10)
        XCTAssertEqual(queue.map(\.id), ["jan-3-2020", "dec-30-2024"])
    }

    func testRandomThrowbackOnlyUsesPhotosAtLeastAYearOld() {
        let items = [
            PhotoItem(id: "old-1", creationDate: date(2015, 1, 1)),
            PhotoItem(id: "old-2", creationDate: date(2019, 6, 1)),
            PhotoItem(id: "old-3", creationDate: date(2025, 12, 18)),
            PhotoItem(id: "recent", creationDate: date(2026, 6, 1)),
            PhotoItem(id: "undated", creationDate: nil),
        ]
        var generator = SeededGenerator(seed: 42)
        let queue = builder.build(from: items, mode: .randomThrowback, excluding: [], now: now, limit: 10, using: &generator)
        XCTAssertEqual(Set(queue.map(\.id)), ["old-1", "old-2", "old-3"])
    }

    func testRandomThrowbackIsRepeatableWithTheSameSeedAndActuallyShuffles() {
        let items = (0..<50).map { PhotoItem(id: "p\($0)", creationDate: date(2000 + $0 % 20, 1, 1)) }
        var first = SeededGenerator(seed: 7)
        var second = SeededGenerator(seed: 7)
        let a = builder.build(from: items, mode: .randomThrowback, excluding: [], now: now, limit: 50, using: &first)
        let b = builder.build(from: items, mode: .randomThrowback, excluding: [], now: now, limit: 50, using: &second)
        XCTAssertEqual(a, b)
        XCTAssertEqual(Set(a), Set(items))
        XCTAssertNotEqual(a, ReviewQueueBuilder.oldestFirst(items))
    }

    func testScreenshotsModeOnlyShowsScreenshotsOldestFirst() {
        let items = [
            PhotoItem(id: "shot-new", creationDate: date(2023, 1, 1), isScreenshot: true),
            PhotoItem(id: "photo", creationDate: date(2010, 1, 1)),
            PhotoItem(id: "shot-old", creationDate: date(2016, 1, 1), isScreenshot: true),
        ]
        let queue = builder.build(from: items, mode: .screenshots, excluding: [], now: now, limit: 10)
        XCTAssertEqual(queue.map(\.id), ["shot-old", "shot-new"])
    }

    func testEveryModeHasAStableRawValueForSettingsStorage() {
        XCTAssertEqual(ReviewMode(rawValue: "oldestFirst"), .oldestFirst)
        XCTAssertEqual(ReviewMode(rawValue: "videos"), .videos)
        XCTAssertEqual(ReviewMode.allCases.count, 5)
        XCTAssertEqual(Set(ReviewMode.allCases.map(\.id)).count, 5)
    }
}
