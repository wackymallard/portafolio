import Foundation

/// One workout: when it started, and when each round ended.
///
/// Only moments in time are stored, never a running total. That's why the clock is
/// still right after the phone locks, or after iOS closes the app mid-workout.
public struct Workout: Codable, Identifiable, Hashable, Sendable {
    /// A second tap this soon is a bounce from a tired hand, not another round.
    public static let shortestRound: TimeInterval = 1

    public let id: UUID
    public var name: String
    public let startedAt: Date
    public private(set) var roundEnds: [Date]
    /// Nil while the workout is running.
    public private(set) var finishedAt: Date?

    public init(id: UUID = UUID(), name: String = "", startedAt: Date) {
        self.id = id
        self.name = name
        self.startedAt = startedAt
        roundEnds = []
    }

    // MARK: Changes

    /// - Returns: false when the tap was ignored.
    @discardableResult
    public mutating func countRound(at date: Date) -> Bool {
        guard finishedAt == nil else { return false }
        let previous = roundEnds.last ?? startedAt
        guard abs(date.timeIntervalSince(previous)) >= Self.shortestRound else { return false }
        // If the phone's clock was set back, the count matters more than the split.
        roundEnds.append(max(date, previous))
        return true
    }

    /// Takes back the last tap. Its time goes back to the round in progress.
    public mutating func undoRound() {
        guard finishedAt == nil else { return }
        _ = roundEnds.popLast()
    }

    public mutating func finish(at date: Date) {
        guard finishedAt == nil else { return }
        finishedAt = max(date, roundEnds.last ?? startedAt)
    }

    /// Carries on as if the workout had never been stopped.
    public mutating func resume() {
        finishedAt = nil
    }

    // MARK: Times, in whole seconds

    /// Splits are differences between the totals people see, so a column of splits
    /// always adds up to the time next to it.
    public var rounds: [Round] {
        var previous = 0
        return roundEnds.enumerated().map { index, end in
            let total = seconds(until: end)
            defer { previous = total }
            return Round(number: index + 1, split: total - previous, total: total)
        }
    }

    /// Time from the start, up to `date` or to when the workout was finished.
    public func elapsed(at date: Date) -> Int {
        seconds(until: finishedAt ?? date)
    }

    /// Time since the last round was counted.
    public func currentRound(at date: Date) -> Int {
        max(0, elapsed(at: date) - timeOfLastRound)
    }

    /// The score for a workout done for time. Whatever passed between the last round and
    /// reaching for Finish isn't part of it.
    public var timeOfLastRound: Int {
        roundEnds.last.map(seconds(until:)) ?? 0
    }

    /// Time spent on a round that wasn't completed.
    public var unfinishedRound: Int {
        finishedAt.map(currentRound(at:)) ?? 0
    }

    public var averageSplit: Int? {
        guard !roundEnds.isEmpty else { return nil }
        return Int((Double(timeOfLastRound) / Double(roundEnds.count)).rounded())
    }

    /// Nil when no round stands out. The first of equals wins.
    public var fastestRound: Round? {
        let rounds = rounds
        guard let fastest = rounds.min(by: { $0.split < $1.split }),
              rounds.contains(where: { $0.split > fastest.split })
        else { return nil }
        return fastest
    }

    private func seconds(until date: Date) -> Int {
        // Dates lose about a ten-millionth of a second, enough to turn 5.0 into 4.
        max(0, Int((date.timeIntervalSince(startedAt) + 0.001).rounded(.down)))
    }
}

public struct Round: Identifiable, Hashable, Sendable {
    public let number: Int
    public let split: Int
    /// Time from the start of the workout to the end of this round.
    public let total: Int

    public var id: Int { number }
}
