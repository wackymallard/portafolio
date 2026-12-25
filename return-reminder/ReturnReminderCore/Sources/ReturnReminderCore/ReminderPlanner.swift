import Foundation

public struct ReminderPreferences: Equatable, Sendable {
    /// How many days before the deadline to send a reminder; 0 is the last day itself.
    public var daysBefore: Set<Int>
    public var hour: Int
    public var minute: Int

    public init(daysBefore: Set<Int>, hour: Int, minute: Int) {
        self.daysBefore = daysBefore
        self.hour = hour
        self.minute = minute
    }
}

public struct PlannedReminder: Equatable, Sendable {
    public let receiptID: UUID
    public let day: CalendarDay
    public let daysLeft: Int
    public let fireDate: Date

    public var identifier: String { "reminder-\(receiptID.uuidString)-\(daysLeft)" }
}

public enum ReminderPlanner {
    /// iOS keeps only 64 pending notifications per app and silently drops the rest.
    /// Staying under that leaves room for snoozed reminders.
    public static let limit = 56

    /// The reminders still to come, soonest first.
    ///
    /// When there are more than `limit`, the soonest are kept. The app plans again each time it
    /// opens, which brings in the later ones as earlier ones are delivered.
    public static func plan(
        deadlines: [UUID: CalendarDay],
        preferences: ReminderPreferences,
        now: Date,
        timeZone: TimeZone = .current,
        limit: Int = limit
    ) -> [PlannedReminder] {
        let upcoming = deadlines.flatMap { id, deadline in
            preferences.daysBefore.compactMap { daysLeft -> PlannedReminder? in
                let day = deadline.adding(days: -daysLeft)
                let fireDate = day.date(hour: preferences.hour, minute: preferences.minute, timeZone: timeZone)
                guard fireDate > now else { return nil }
                return PlannedReminder(receiptID: id, day: day, daysLeft: daysLeft, fireDate: fireDate)
            }
        }
        return Array(upcoming.sorted { ($0.fireDate, $0.identifier) < ($1.fireDate, $1.identifier) }.prefix(limit))
    }
}
