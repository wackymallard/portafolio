import Foundation
import Observation
import PhotoCleanupCore

/// Runs one five-minute session: loads the photos, keeps time, records
/// decisions and decides when the session is over.
@MainActor
@Observable
final class SessionViewModel {
    enum Phase: Equatable {
        case loading
        case reviewing
        case finished(EndReason)
        case nothingToReview
    }

    enum EndReason: Equatable {
        case timeUp
        case outOfPhotos
        case endedEarly
    }

    let mode: ReviewMode
    private(set) var phase: Phase = .loading
    private(set) var session: ReviewSession
    private(set) var now: Date = .now

    /// The photos marked for deletion when the session ended. This list stays
    /// put on the summary screen while the user changes their mind about some.
    private(set) var deletionCandidates: [PhotoItem] = []

    init(mode: ReviewMode, duration: TimeInterval = AppConfig.sessionLength) {
        self.mode = mode
        self.session = ReviewSession(queue: [], duration: duration)
    }

    var remaining: TimeInterval { session.clock.remaining(at: now) }
    var fractionRemaining: Double { 1 - session.clock.fractionElapsed(at: now) }
    var currentPhoto: PhotoItem? { session.current }
    var canUndo: Bool { phase == .reviewing && !session.entries.isEmpty }
    var photoIDsToDelete: [String] { session.photosToDelete.map(\.id) }

    func load(from library: PhotoLibraryService, excluding reviewedIDs: Set<String>, includeVideos: Bool) async {
        guard phase == .loading else { return }
        let items = await library.loadPhotoItems()
        let mode = self.mode
        let queue = await Task.detached(priority: .userInitiated) {
            ReviewQueueBuilder().build(
                from: items,
                mode: mode,
                excluding: reviewedIDs,
                includeVideos: includeVideos,
                now: .now,
                limit: AppConfig.maxPhotosPerSession
            )
        }.value

        guard !queue.isEmpty else {
            phase = .nothingToReview
            return
        }
        session = ReviewSession(queue: queue, duration: session.clock.duration)
        now = .now
        session.clock.start(at: now)
        phase = .reviewing
    }

    /// Called a few times a second to update the countdown.
    func tick(at date: Date = .now) {
        now = date
        if phase == .reviewing, session.clock.isExpired(at: date) {
            finish(.timeUp)
        }
    }

    func decide(_ decision: Decision) {
        guard phase == .reviewing else { return }
        session.decide(decision)
        if session.isOutOfPhotos {
            finish(.outOfPhotos)
        }
    }

    func undo() {
        guard phase == .reviewing else { return }
        session.undo()
    }

    func endEarly() {
        guard phase == .reviewing else { return }
        finish(.endedEarly)
    }

    /// Stops the clock while the app is in the background.
    func pause() {
        guard phase == .reviewing else { return }
        session.clock.pause(at: .now)
    }

    func resume() {
        guard phase == .reviewing else { return }
        now = .now
        session.clock.start(at: now)
    }

    func isMarkedForDeletion(_ photo: PhotoItem) -> Bool {
        session.decision(forPhotoID: photo.id) == .delete
    }

    func toggleDeletion(of photo: PhotoItem) {
        session.toggleDecision(forPhotoID: photo.id)
    }

    func summary(deletedCount: Int, bytesCleared: Int64) -> SessionSummary {
        SessionSummary(
            reviewedPhotoIDs: session.reviewedPhotoIDs,
            deletedCount: deletedCount,
            bytesCleared: bytesCleared,
            duration: session.clock.elapsed(at: now)
        )
    }

    private func finish(_ reason: EndReason) {
        session.clock.pause(at: now)
        deletionCandidates = session.photosToDelete
        phase = .finished(reason)
    }
}
