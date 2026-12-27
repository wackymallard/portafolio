import XCTest
@testable import PhotoCleanupCore

final class ReviewSessionTests: XCTestCase {
    private let photos = (1...4).map { PhotoItem(id: "p\($0)", creationDate: nil) }

    func testDecisionsMoveThroughTheQueue() {
        var session = ReviewSession(queue: photos, duration: 300)
        XCTAssertEqual(session.current?.id, "p1")
        XCTAssertEqual(session.upcoming(2).map(\.id), ["p2", "p3"])

        XCTAssertEqual(session.decide(.keep)?.id, "p1")
        XCTAssertEqual(session.decide(.delete)?.id, "p2")

        XCTAssertEqual(session.current?.id, "p3")
        XCTAssertEqual(session.position, 2)
        XCTAssertEqual(session.reviewedCount, 2)
        XCTAssertEqual(session.keptCount, 1)
        XCTAssertEqual(session.photosToDelete.map(\.id), ["p2"])
        XCTAssertEqual(session.reviewedPhotoIDs, ["p1", "p2"])
    }

    func testUndoShowsThePreviousPhotoAgain() {
        var session = ReviewSession(queue: photos, duration: 300)
        session.decide(.delete)
        let undone = session.undo()
        XCTAssertEqual(undone?.photo.id, "p1")
        XCTAssertEqual(undone?.decision, .delete)
        XCTAssertEqual(session.current?.id, "p1")
        XCTAssertTrue(session.photosToDelete.isEmpty)
        XCTAssertNil(session.undo(), "Nothing left to undo")
    }

    func testRunningOutOfPhotos() {
        var session = ReviewSession(queue: Array(photos.prefix(2)), duration: 300)
        session.decide(.keep)
        XCTAssertFalse(session.isOutOfPhotos)
        XCTAssertEqual(session.upcoming(3), [])
        session.decide(.keep)
        XCTAssertTrue(session.isOutOfPhotos)
        XCTAssertNil(session.current)
        XCTAssertNil(session.decide(.delete), "No photo left to decide on")
        XCTAssertEqual(session.reviewedCount, 2)
        XCTAssertTrue(session.isFinished(at: Date()))
    }

    func testEmptyQueueIsOutOfPhotosImmediately() {
        let session = ReviewSession(queue: [], duration: 300)
        XCTAssertTrue(session.isOutOfPhotos)
        XCTAssertNil(session.current)
    }

    func testFinishesWhenTimeRunsOut() {
        let start = Date(timeIntervalSince1970: 0)
        var session = ReviewSession(queue: photos, duration: 300)
        session.clock.start(at: start)
        XCTAssertFalse(session.isFinished(at: start.addingTimeInterval(299)))
        XCTAssertTrue(session.isFinished(at: start.addingTimeInterval(300)))
    }

    func testChangingDecisionsOnTheSummaryScreen() {
        var session = ReviewSession(queue: photos, duration: 300)
        session.decide(.delete)
        session.decide(.delete)
        session.decide(.keep)

        session.toggleDecision(forPhotoID: "p1")
        XCTAssertEqual(session.decision(forPhotoID: "p1"), .keep)
        XCTAssertEqual(session.photosToDelete.map(\.id), ["p2"])

        session.toggleDecision(forPhotoID: "p1")
        XCTAssertEqual(session.decision(forPhotoID: "p1"), .delete)

        session.setDecision(.delete, forPhotoID: "p3")
        XCTAssertEqual(session.photosToDelete.map(\.id), ["p1", "p2", "p3"])

        // Photos that weren't reviewed can't be changed.
        session.toggleDecision(forPhotoID: "p4")
        XCTAssertNil(session.decision(forPhotoID: "p4"))
        XCTAssertEqual(session.position, 3)
    }
}
