import Foundation

/// A day on the calendar with no time or time zone attached.
///
/// Return deadlines are printed as days, not instants. Storing them this way keeps
/// "return by Jan 8" on Jan 8 when the phone changes time zone.
public struct CalendarDay: Hashable, Comparable, Codable, Sendable {
    public let year: Int
    public let month: Int
    public let day: Int

    /// Returns nil for days that don't exist, such as Feb 30.
    public init?(year: Int, month: Int, day: Int) {
        guard (1...9999).contains(year), (1...12).contains(month), (1...31).contains(day) else { return nil }
        let components = DateComponents(year: year, month: month, day: day)
        guard let date = Self.utc.date(from: components),
              Self.utc.dateComponents([.year, .month, .day], from: date) == components
        else { return nil }
        self.init(uncheckedYear: year, month: month, day: day)
    }

    public init(_ date: Date, timeZone: TimeZone = .current) {
        let parts = Self.gregorian(timeZone).dateComponents([.year, .month, .day], from: date)
        self.init(uncheckedYear: parts.year!, month: parts.month!, day: parts.day!)
    }

    /// Rebuilds a day from `key`.
    public init?(key: Int) {
        self.init(year: key / 10_000, month: key / 100 % 100, day: key % 100)
    }

    private init(uncheckedYear year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// The day as a sortable number: Jan 8, 2027 is 20270108.
    public var key: Int { year * 10_000 + month * 100 + day }

    public func adding(days: Int) -> CalendarDay {
        CalendarDay(Self.utc.date(byAdding: .day, value: days, to: utcDate)!, timeZone: Self.utc.timeZone)
    }

    /// Whole days from this day to `other`; negative when `other` is earlier.
    public func days(until other: CalendarDay) -> Int {
        Self.utc.dateComponents([.day], from: utcDate, to: other.utcDate).day!
    }

    /// The instant this day reaches the given wall-clock time.
    public func date(hour: Int = 0, minute: Int = 0, timeZone: TimeZone = .current) -> Date {
        let components = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)
        return Self.gregorian(timeZone).date(from: components)!
    }

    public static func < (lhs: CalendarDay, rhs: CalendarDay) -> Bool { lhs.key < rhs.key }

    private var utcDate: Date {
        Self.utc.date(from: DateComponents(year: year, month: month, day: day))!
    }

    private static let utc = gregorian(TimeZone(secondsFromGMT: 0)!)

    private static func gregorian(_ timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }
}
