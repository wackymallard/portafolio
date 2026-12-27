import Foundation

/// The date printed on a food label: a year, month and day, with no time or time zone.
///
/// Storing a `Date` instead would shift the expiry by a day for anyone who travels.
struct CalendarDay: Hashable, Comparable, Sendable {
    /// The day as `yyyymmdd`, for example `20261225`. It sorts in date order, so it can be stored and queried.
    let key: Int

    init(key: Int) {
        self.key = key
    }

    init(year: Int, month: Int, day: Int) {
        key = year * 10_000 + month * 100 + day
    }

    init(_ date: Date, timeZone: TimeZone = .current) {
        let parts = Self.calendar(in: timeZone).dateComponents([.year, .month, .day], from: date)
        self.init(year: parts.year!, month: parts.month!, day: parts.day!)
    }

    var year: Int { key / 10_000 }
    var month: Int { key / 100 % 100 }
    var day: Int { key % 100 }

    /// The moment this day reaches the given wall-clock time in a time zone.
    func date(hour: Int = 0, minute: Int = 0, timeZone: TimeZone = .current) -> Date {
        let parts = DateComponents(year: year, month: month, day: day, hour: hour, minute: minute)
        return Self.calendar(in: timeZone).date(from: parts)!
    }

    func adding(days: Int) -> CalendarDay {
        let moved = Self.utc.date(byAdding: .day, value: days, to: date(timeZone: .gmt))!
        return CalendarDay(moved, timeZone: .gmt)
    }

    /// Whole days from this day to another. Negative when the other day is earlier.
    func days(until other: CalendarDay) -> Int {
        Self.utc.dateComponents([.day], from: date(timeZone: .gmt), to: other.date(timeZone: .gmt)).day!
    }

    static func < (lhs: CalendarDay, rhs: CalendarDay) -> Bool {
        lhs.key < rhs.key
    }

    private static let utc = calendar(in: .gmt)

    private static func calendar(in timeZone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar
    }
}
