import Foundation

public enum TimeUnit: String, CaseIterable, Sendable {
    case day, month, year
}

/// A day on the calendar with no time and no time zone.
///
/// Purchase and end dates are days, not instants. Storing them as `Date` would
/// shift them by a day when the owner travels, so all date maths happens here.
public struct CalendarDay: Hashable, Comparable, Sendable {
    public let year: Int
    public let month: Int
    public let day: Int

    /// Returns nil if there's no such day, such as 30 February.
    public init?(year: Int, month: Int, day: Int) {
        guard year > 0, (1...12).contains(month), (1...31).contains(day) else { return nil }
        let candidate = CalendarDay(unchecked: year, month, day)
        guard CalendarDay(candidate.utcDate, calendar: Self.utc) == candidate else { return nil }
        self = candidate
    }

    /// The day `date` falls on in the given time zone.
    public init(_ date: Date, timeZone: TimeZone = .current) {
        self.init(date, calendar: Self.gregorian(timeZone))
    }

    /// Reads a stored `key` such as `20260415`. Returns nil if it isn't a real day.
    public init?(key: Int) {
        self.init(year: key / 10_000, month: key / 100 % 100, day: key % 100)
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
    public func adding(_ value: Int, _ unit: TimeUnit) -> CalendarDay {
        let component: Calendar.Component =
            switch unit {
            case .day: .day
            case .month: .month
            case .year: .year
            }
        return CalendarDay(Self.utc.date(byAdding: component, value: value, to: utcDate)!, calendar: Self.utc)
    }

    /// Days from this day to `other`. Negative when `other` is earlier.
    public func days(until other: CalendarDay) -> Int {
        Self.utc.dateComponents([.day], from: utcDate, to: other.utcDate).day!
    }

    /// Whole months from this day to `other`.
    public func months(until other: CalendarDay) -> Int {
        Self.utc.dateComponents([.month], from: utcDate, to: other.utcDate).month!
    }

    public static func < (lhs: CalendarDay, rhs: CalendarDay) -> Bool {
        lhs.key < rhs.key
    }

    // MARK: Private

    private init(unchecked year: Int, _ month: Int, _ day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    private init(_ date: Date, calendar: Calendar) {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        self.init(unchecked: parts.year!, parts.month!, parts.day!)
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
