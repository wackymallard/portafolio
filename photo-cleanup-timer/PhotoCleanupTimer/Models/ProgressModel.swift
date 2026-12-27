import Foundation
import Observation
import OSLog
import PhotoCleanupCore

/// The user's saved progress, observable by SwiftUI.
@MainActor
@Observable
final class ProgressModel {
    private(set) var snapshot: ProgressSnapshot

    @ObservationIgnored var calendar: Calendar = .current
    private let persistence: any ProgressPersistence
    private let logger = Logger(subsystem: "PhotoCleanupTimer", category: "Progress")

    init(persistence: any ProgressPersistence = FileProgressPersistence.inApplicationSupport()) {
        self.persistence = persistence
        self.snapshot = (try? persistence.load()) ?? ProgressSnapshot()
    }

    func currentStreak(asOf date: Date = .now) -> Int {
        snapshot.streak(asOf: date, calendar: calendar)
    }

    func record(_ summary: SessionSummary) {
        snapshot.recordSession(summary, on: .now, calendar: calendar)
        save()
    }

    /// Lets photos the user already reviewed show up in sessions again.
    /// Totals and streaks are kept.
    func forgetReviewedPhotos() {
        snapshot.reviewedPhotoIDs.removeAll()
        save()
    }

    private func save() {
        do {
            try persistence.save(snapshot)
        } catch {
            logger.error("Couldn't save progress: \(error.localizedDescription, privacy: .public)")
        }
    }
}
