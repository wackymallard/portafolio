import XCTest
@testable import PhotoCleanupCore

final class VideoSupportTests: XCTestCase {
    private let builder = ReviewQueueBuilder(calendar: utcCalendar)
    private let now = date(2026, 12, 20)

    private let library = [
        PhotoItem(id: "photo-2012", creationDate: date(2012, 1, 1)),
        PhotoItem(id: "short-video-2014", creationDate: date(2014, 1, 1), kind: .video, duration: 8),
        PhotoItem(id: "long-video-2019", creationDate: date(2019, 1, 1), kind: .video, duration: 600),
        PhotoItem(id: "long-video-2016", creationDate: date(2016, 1, 1), kind: .video, duration: 600),
        PhotoItem(id: "shot-2018", creationDate: date(2018, 1, 1), isScreenshot: true),
        PhotoItem(id: "video-2025-dec", creationDate: date(2025, 12, 21), kind: .video, duration: 30),
    ]

    func testOtherModesMixVideosInWithPhotos() {
        let queue = builder.build(from: library, mode: .oldestFirst, excluding: [], now: now, limit: 10)
        XCTAssertEqual(queue.map(\.id), [
            "photo-2012", "short-video-2014", "long-video-2016", "shot-2018", "long-video-2019", "video-2025-dec",
        ])

        let thisWeek = builder.build(from: library, mode: .thisWeekInPastYears, excluding: [], now: now, limit: 10)
        XCTAssertEqual(thisWeek.map(\.id), ["video-2025-dec"])
    }

    func testVideosModeShowsOnlyVideosLongestFirstThenOldest() {
        let queue = builder.build(from: library, mode: .videos, excluding: ["short-video-2014"], now: now, limit: 10)
        XCTAssertEqual(queue.map(\.id), ["long-video-2016", "long-video-2019", "video-2025-dec"])
    }

    func testTurningVideosOffLeavesThemOutOfEveryModeButVideos() {
        let oldest = builder.build(from: library, mode: .oldestFirst, excluding: [], includeVideos: false, now: now, limit: 10)
        XCTAssertEqual(oldest.map(\.id), ["photo-2012", "shot-2018"])

        var generator = SeededGenerator(seed: 1)
        let random = builder.build(
            from: library, mode: .randomThrowback, excluding: [], includeVideos: false, now: now, limit: 10, using: &generator
        )
        XCTAssertEqual(Set(random.map(\.id)), ["photo-2012", "shot-2018"])

        let videos = builder.build(from: library, mode: .videos, excluding: [], includeVideos: false, now: now, limit: 10)
        XCTAssertEqual(videos.count, 4, "Choosing the Videos mode always shows videos")
    }

    func testScreenshotsModeNeverShowsVideos() {
        let items = [PhotoItem(id: "odd", creationDate: date(2015, 1, 1), isScreenshot: true, kind: .video, duration: 5)]
        XCTAssertTrue(builder.build(from: items, mode: .screenshots, excluding: [], now: now, limit: 10).isEmpty)
    }

    func testPhotosNeverHaveADuration() {
        let item = PhotoItem(id: "p", creationDate: nil, kind: .photo, duration: 99)
        XCTAssertEqual(item.duration, 0)
        XCTAssertFalse(item.isVideo)
        XCTAssertEqual(PhotoItem(id: "v", creationDate: nil, kind: .video, duration: -3).duration, 0)
    }

    func testDurationFormatting() {
        XCTAssertEqual(DurationFormatter.string(for: 0), "0:00")
        XCTAssertEqual(DurationFormatter.string(for: 0.3), "0:01")
        XCTAssertEqual(DurationFormatter.string(for: 7.6), "0:08")
        XCTAssertEqual(DurationFormatter.string(for: 42), "0:42")
        XCTAssertEqual(DurationFormatter.string(for: 725), "12:05")
        XCTAssertEqual(DurationFormatter.string(for: 3789), "1:03:09")
    }

    func testMediaCountPhrases() {
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 1, videos: 0), "1 photo")
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 3, videos: 0), "3 photos")
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 0, videos: 1), "1 video")
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 2, videos: 1), "2 photos and 1 video")
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 0, videos: 0), "0 photos")
        XCTAssertEqual(MediaCountFormatter.phrase(photos: 2, videos: 3, titleCase: true), "2 Photos and 3 Videos")
        XCTAssertEqual(MediaCountFormatter.phrase(for: library), "2 photos and 4 videos")
    }
}
