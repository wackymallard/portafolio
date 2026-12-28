import Foundation
import Observation
import RoundKit

/// Every change goes through here and is saved right away, so closing the app
/// mid-workout loses nothing.
@MainActor
@Observable
final class WorkoutStore {
    private(set) var logbook: Logbook
    /// Set when a workout is finished, to show its splits.
    var justFinished: Workout?
    /// A problem to tell the athlete about.
    var problem: String?

    @ObservationIgnored private let file: LogbookFile

    init(file: LogbookFile) {
        self.file = file
        do {
            logbook = try file.load() ?? Logbook()
        } catch {
            logbook = Logbook()
            try? file.setAside()
            problem = "Your saved workouts couldn't be read, so RoundTap is starting over. The old file was kept on this iPhone."
        }
    }

    var current: Workout? { logbook.current }

    /// - Returns: false when the tap was ignored.
    @discardableResult
    func tap() -> Bool {
        guard logbook.tap(at: .now) else { return false }
        save()
        return true
    }

    func undoRound() {
        logbook.undoRound()
        save()
    }

    func finish() {
        justFinished = logbook.finish(at: .now)
        save()
    }

    func resume(_ workout: Workout) {
        logbook.resume(workout.id)
        justFinished = nil
        save()
    }

    func rename(_ workout: Workout, to name: String) {
        logbook.rename(workout.id, to: name)
        save()
    }

    func delete(_ workouts: [Workout]) {
        workouts.forEach { logbook.delete($0.id) }
        save()
    }

    private func save() {
        do {
            try file.save(logbook)
        } catch {
            problem = "This workout couldn't be saved. \(error.localizedDescription)"
        }
    }
}
