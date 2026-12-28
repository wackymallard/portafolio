import Foundation

/// What the app needs to know about one event on the calendar.
public struct CalendarEvent: Hashable, Sendable {
    public var title: String
    public var calendarID: String
    public var start: Date
    public var end: Date
    public var isAllDay: Bool
    /// False for events marked as free, cancelled or declined.
    public var isBusy: Bool

    public init(
        title: String, calendarID: String = "", start: Date, end: Date, isAllDay: Bool = false, isBusy: Bool = true
    ) {
        self.title = title
        self.calendarID = calendarID
        self.start = start
        self.end = end
        self.isAllDay = isAllDay
        self.isBusy = isBusy
    }
}

/// A working day and the openings in it.
public struct OpenDay: Identifiable, Hashable, Sendable {
    /// Midnight at the start of the day.
    public var date: Date
    /// Appointments when offering times, or stretches of free time when offering ranges.
    public var openings: [DateInterval]
    /// Titles of all-day events. Many calendars mark these as free even for a day away,
    /// so the app shows them and leaves the decision to the user.
    public var allDayEvents: [String]

    public var id: Date { date }
}

public struct SlotFinder: Sendable {
    public var preferences: Preferences
    public var calendar: Calendar

    public init(preferences: Preferences, calendar: Calendar) {
        self.preferences = preferences
        self.calendar = calendar
    }

    /// The working days from `start` on, including the ones with no openings. Days off are left out.
    public func days(from start: Date, now: Date, events: [CalendarEvent]) -> [OpenDay] {
        let events = events.filter { !preferences.ignoredCalendars.contains($0.calendarID) }
        let busy = events.filter { $0.isBusy && $0.end > $0.start }.map { event in
            let gap = event.isAllDay ? 0 : minutes(preferences.gap)
            return DateInterval(start: event.start - gap, end: event.end + gap)
        }
        let earliest = now + minutes(preferences.notice)

        return (0..<preferences.daysAhead).compactMap { offset in
            let date = calendar.date(byAdding: .day, value: offset, to: calendar.startOfDay(for: start))!
            let workDay = preferences.week[calendar.component(.weekday, from: date) - 1]
            guard workDay.isOn else { return nil }

            let nextDate = calendar.date(byAdding: .day, value: 1, to: date)!
            let opens = time(workDay.start, on: date)
            let closes = time(workDay.end, on: workDay.endsNextDay ? nextDate : date)
            return OpenDay(
                date: date,
                openings: freeTime(from: opens, to: closes, around: busy).flatMap { openings(in: $0, after: earliest) },
                allDayEvents: events.filter { $0.isAllDay && $0.start < nextDate && $0.end > date }
                    .map(\.title).withoutRepeats)
        }
    }

    /// The openings to offer unless the user picks others: spread over the day, so a client
    /// who can't do mornings still sees an afternoon.
    public func suggestions(for day: OpenDay) -> [DateInterval] {
        let openings = day.openings
        let limit = preferences.timesPerDay
        guard preferences.style == .times, limit > 0, openings.count > limit else { return openings }
        guard limit > 1 else { return [openings[0]] }
        return (0..<limit).map { openings[($0 * (openings.count - 1) + (limit - 1) / 2) / (limit - 1)] }
    }

    private func freeTime(from opens: Date, to closes: Date, around busy: [DateInterval]) -> [DateInterval] {
        var free: [DateInterval] = []
        var cursor = opens
        for event in busy.sorted() where event.end > cursor && event.start < closes {
            if event.start > cursor { free.append(DateInterval(start: cursor, end: event.start)) }
            cursor = event.end
        }
        if cursor < closes { free.append(DateInterval(start: cursor, end: closes)) }
        return free
    }

    private func openings(in free: DateInterval, after earliest: Date) -> [DateInterval] {
        let length = minutes(preferences.length)
        switch preferences.style {
        case .ranges:
            let start = roundedUp(max(free.start, earliest))
            return start + length <= free.end ? [DateInterval(start: start, end: free.end)] : []
        case .times:
            // The times never overlap, so two clients can't both pick a time that only fits one.
            // They count from the start of the free time, not from `earliest`, so today's
            // times don't shift while the user is choosing.
            var openings: [DateInterval] = []
            var start = roundedUp(free.start)
            while start + length <= free.end {
                if start >= earliest { openings.append(DateInterval(start: start, duration: length)) }
                start = roundedUp(start + length + minutes(preferences.gap))
            }
            return openings
        }
    }

    private func roundedUp(_ date: Date) -> Date {
        let parts = calendar.dateComponents([.minute, .second, .nanosecond], from: date)
        let intoHour = minutes(parts.minute!) + Double(parts.second!) + Double(parts.nanosecond!) / 1e9
        let step = minutes(preferences.startEvery)
        return date + (intoHour / step).rounded(.up) * step - intoHour
    }

    private func time(_ minutes: Int, on date: Date) -> Date {
        calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: date)!
    }

    private func minutes(_ count: Int) -> TimeInterval {
        TimeInterval(count * 60)
    }
}

extension [String] {
    /// The same holiday is often on several calendars.
    fileprivate var withoutRepeats: [String] {
        var seen: Set<String> = []
        return filter { seen.insert($0).inserted }
    }
}
