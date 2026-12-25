import Foundation

/// A day on the calendar with no time and no time zone.
///
/// Due dates are days, not instants. Storing them as `Date` would shift them
/// by a day when the homeowner travels, so all due-date maths happens here.
public struct CalendarDay: Hashable, Comparable, Codable, Sendable {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// The day `date` falls on in the given time zone.
    public init(_ date: Date, timeZone: TimeZone = .current) {
        self.init(date, calendar: Self.gregorian(timeZone))
    }

    /// Reads a stored `key` such as `20260415`. Returns nil if it isn't a real day.
    public init?(key: Int) {
        let candidate = CalendarDay(year: key / 10_000, month: key / 100 % 100, day: key % 100)
        guard candidate.year > 0, CalendarDay(candidate.utcDate, calendar: Self.utc) == candidate else {
            return nil
        }
        self = candidate
    }

    /// A sortable integer for storage: 15 April 2026 is `20260415`.
    public var key: Int { year * 10_000 + month * 100 + day }

    /// Noon on this day, for date pickers and formatters. Noon always exists;
    /// midnight is skipped in some time zones when the clocks change.
    public func date(timeZone: TimeZone = .current) -> Date {
        let parts = DateComponents(year: year, month: month, day: day, hour: 12)
        return Self.gregorian(timeZone).date(from: parts)!
    }

    /// Month and year steps land on the last day of a shorter month,
    /// so 31 January plus one month is 28 (or 29) February.
    public func adding(_ value: Int, _ unit: RepeatRule.Unit) -> CalendarDay {
        let component: Calendar.Component =
            switch unit {
            case .day: .day
            case .week: .weekOfYear
            case .month: .month
            case .year: .year
            }
        let moved = Self.utc.date(byAdding: component, value: value, to: utcDate)!
        return CalendarDay(moved, calendar: Self.utc)
    }

    /// Days from this day to `other`. Negative when `other` is earlier.
    public func days(until other: CalendarDay) -> Int {
        Self.utc.dateComponents([.day], from: utcDate, to: other.utcDate).day!
    }

    public static func < (lhs: CalendarDay, rhs: CalendarDay) -> Bool {
        lhs.key < rhs.key
    }

    // MARK: Private

    private init(_ date: Date, calendar: Calendar) {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(year: parts.year!, month: parts.month!, day: parts.day!)
    }

    private static let utc = gregorian(.gmt)

    /// Always Gregorian, even when the phone is set to another calendar.
    private static func gregorian(_ timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }

    private var utcDate: Date { date(timeZone: .gmt) }
}

/// A time on the clock, such as 9:00 AM.
public struct TimeOfDay: Hashable, Comparable, Sendable {
    public let minutesSinceMidnight: Int

    public init(minutesSinceMidnight: Int) {
        self.minutesSinceMidnight = min(max(minutesSinceMidnight, 0), 24 * 60 - 1)
    }

    public init(hour: Int, minute: Int = 0) {
        self.init(minutesSinceMidnight: hour * 60 + minute)
    }

    public init(_ date: Date, calendar: Calendar = .current) {
        self.init(
            hour: calendar.component(.hour, from: date),
            minute: calendar.component(.minute, from: date))
    }

    public var hour: Int { minutesSinceMidnight / 60 }
    public var minute: Int { minutesSinceMidnight % 60 }

    public static func < (lhs: TimeOfDay, rhs: TimeOfDay) -> Bool {
        lhs.minutesSinceMidnight < rhs.minutesSinceMidnight
    }
}
