import Foundation

/// Everything the app keeps: the workout in progress, if any, and the finished ones.
public struct Logbook: Codable, Equatable, Sendable {
    public private(set) var current: Workout?
    /// Newest first.
    public private(set) var finished: [Workout] = []

    public init() {}

    /// The big button. It starts a workout, then counts its rounds.
    /// - Returns: false when the tap was ignored.
    @discardableResult
    public mutating func tap(at date: Date) -> Bool {
        guard current == nil else { return current!.countRound(at: date) }
        current = Workout(startedAt: date)
        return true
    }

    public mutating func undoRound() {
        current?.undoRound()
    }

    /// Moves the current workout to the finished ones. With no rounds there's nothing
    /// worth keeping, so it's dropped.
    /// - Returns: the finished workout, or nil if it was dropped.
    @discardableResult
    public mutating func finish(at date: Date) -> Workout? {
        guard var workout = current else { return nil }
        current = nil
        guard !workout.roundEnds.isEmpty else { return nil }
        workout.finish(at: date)
        finished.insert(workout, at: 0)
        return workout
    }

    /// For a Finish pressed by mistake.
    public mutating func resume(_ id: Workout.ID) {
        guard current == nil, let index = finished.firstIndex(where: { $0.id == id }) else { return }
        var workout = finished.remove(at: index)
        workout.resume()
        current = workout
    }

    public mutating func rename(_ id: Workout.ID, to name: String) {
        guard let index = finished.firstIndex(where: { $0.id == id }) else { return }
        finished[index].name = name
    }

    public mutating func delete(_ id: Workout.ID) {
        finished.removeAll { $0.id == id }
    }
}
