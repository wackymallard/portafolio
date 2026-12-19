import Foundation

/// A calendar date with no time of day, for tracking streaks.
public struct CalendarDay: Codable, Hashable, Comparable, Sendable {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    public init(_ date: Date, calendar: Calendar) {
        let components = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(year: components.year ?? 0, month: components.month ?? 0, day: components.day ?? 0)
    }

    public func adding(days: Int, calendar: Calendar) -> CalendarDay? {
        let components = DateComponents(year: year, month: month, day: day)
        guard let start = calendar.date(from: components),
              let shifted = calendar.date(byAdding: .day, value: days, to: start)
        else { return nil }
        return CalendarDay(shifted, calendar: calendar)
    }

    public static func < (lhs: CalendarDay, rhs: CalendarDay) -> Bool {
        (lhs.year, lhs.month, lhs.day) < (rhs.year, rhs.month, rhs.day)
    }
}

/// What one finished session adds to the user's progress.
public struct SessionSummary: Equatable, Sendable {
    public var reviewedPhotoIDs: [String]
    public var deletedCount: Int
    public var bytesCleared: Int64
    public var duration: TimeInterval

    public init(reviewedPhotoIDs: [String], deletedCount: Int, bytesCleared: Int64, duration: TimeInterval) {
        self.reviewedPhotoIDs = reviewedPhotoIDs
        self.deletedCount = deletedCount
        self.bytesCleared = bytesCleared
        self.duration = duration
    }
}

/// Everything the app remembers between launches.
public struct ProgressSnapshot: Codable, Equatable, Sendable {
    /// Photos already seen, so new sessions skip them.
    public var reviewedPhotoIDs: Set<String> = []
    public var photosReviewed = 0
    public var photosDeleted = 0
    public var bytesCleared: Int64 = 0
    public var sessionsCompleted = 0
    public var secondsSpent: TimeInterval = 0
    public var currentStreak = 0
    public var longestStreak = 0
    public var lastSessionDay: CalendarDay?

    public init() {}

    /// Adds a finished session and updates the daily streak.
    public mutating func recordSession(_ summary: SessionSummary, on date: Date, calendar: Calendar) {
        reviewedPhotoIDs.formUnion(summary.reviewedPhotoIDs)
        photosReviewed += summary.reviewedPhotoIDs.count
        photosDeleted += summary.deletedCount
        bytesCleared += summary.bytesCleared
        secondsSpent += summary.duration
        sessionsCompleted += 1

        let today = CalendarDay(date, calendar: calendar)
        if let last = lastSessionDay, last == today {
            currentStreak = max(currentStreak, 1)
        } else if let last = lastSessionDay, last.adding(days: 1, calendar: calendar) == today {
            currentStreak += 1
        } else {
            currentStreak = 1
        }
        lastSessionDay = today
        longestStreak = max(longestStreak, currentStreak)
    }

    /// The streak to show on `date`. It stays alive until the end of the day
    /// after the last session, then drops to zero.
    public func streak(asOf date: Date, calendar: Calendar) -> Int {
        guard let last = lastSessionDay else { return 0 }
        let today = CalendarDay(date, calendar: calendar)
        if last == today || last.adding(days: 1, calendar: calendar) == today {
            return currentStreak
        }
        return 0
    }

    // Decode field by field with defaults, so a saved file from an older
    // version of the app still loads after new fields are added.
    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        reviewedPhotoIDs = try container.decodeIfPresent(Set<String>.self, forKey: .reviewedPhotoIDs) ?? []
        photosReviewed = try container.decodeIfPresent(Int.self, forKey: .photosReviewed) ?? 0
        photosDeleted = try container.decodeIfPresent(Int.self, forKey: .photosDeleted) ?? 0
        bytesCleared = try container.decodeIfPresent(Int64.self, forKey: .bytesCleared) ?? 0
        sessionsCompleted = try container.decodeIfPresent(Int.self, forKey: .sessionsCompleted) ?? 0
        secondsSpent = try container.decodeIfPresent(TimeInterval.self, forKey: .secondsSpent) ?? 0
        currentStreak = try container.decodeIfPresent(Int.self, forKey: .currentStreak) ?? 0
        longestStreak = try container.decodeIfPresent(Int.self, forKey: .longestStreak) ?? 0
        lastSessionDay = try container.decodeIfPresent(CalendarDay.self, forKey: .lastSessionDay)
    }
}

/// Where progress is saved.
public protocol ProgressPersistence: Sendable {
    func load() throws -> ProgressSnapshot?
    func save(_ snapshot: ProgressSnapshot) throws
}

/// Saves progress as a JSON file.
public struct FileProgressPersistence: ProgressPersistence {
    public let fileURL: URL

    public init(fileURL: URL) {
        self.fileURL = fileURL
    }

    /// `Application Support/PhotoCleanupTimer/progress.json`
    public static func inApplicationSupport(fileName: String = "progress.json") -> FileProgressPersistence {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        let url = base
            .appendingPathComponent("PhotoCleanupTimer", isDirectory: true)
            .appendingPathComponent(fileName)
        return FileProgressPersistence(fileURL: url)
    }

    public func load() throws -> ProgressSnapshot? {
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return nil }
        let data = try Data(contentsOf: fileURL)
        return try JSONDecoder().decode(ProgressSnapshot.self, from: data)
    }

    public func save(_ snapshot: ProgressSnapshot) throws {
        try FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let data = try JSONEncoder().encode(snapshot)
        try data.write(to: fileURL, options: .atomic)
    }
}

/// Keeps progress in memory only. For SwiftUI previews and tests.
public final class InMemoryProgressPersistence: ProgressPersistence, @unchecked Sendable {
    private let lock = NSLock()
    private var stored: ProgressSnapshot?

    public init(_ snapshot: ProgressSnapshot? = nil) {
        stored = snapshot
    }

    public func load() throws -> ProgressSnapshot? {
        lock.lock()
        defer { lock.unlock() }
        return stored
    }

    public func save(_ snapshot: ProgressSnapshot) throws {
        lock.lock()
        defer { lock.unlock() }
        stored = snapshot
    }
}
