import Foundation

@testable import SlotKit

/// New York, where clocks go forward on March 14, 2027.
let newYork: Calendar = {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "America/New_York")!
    return calendar
}()

/// Monday, January 4, 2027 at midnight in New York.
let monday = at("2027-01-04 00:00")

/// A New York time, written "2027-01-04 09:30".
func at(_ text: String) -> Date {
    let numbers = text.split { "- :".contains($0) }.map { Int($0)! }
    return newYork.date(
        from: DateComponents(
            year: numbers[0], month: numbers[1], day: numbers[2], hour: numbers[3], minute: numbers[4]))!
}

func event(
    _ start: String, _ end: String, title: String = "Busy", calendar: String = "work", allDay: Bool = false,
    busy: Bool = true
) -> CalendarEvent {
    CalendarEvent(title: title, calendarID: calendar, start: at(start), end: at(end), isAllDay: allDay, isBusy: busy)
}

/// One-hour appointments on a single day with no notice, plus whatever a test changes.
func preferences(_ change: (inout Preferences) -> Void = { _ in }) -> Preferences {
    var preferences = Preferences()
    preferences.daysAhead = 1
    preferences.notice = 0
    change(&preferences)
    return preferences
}

func find(
    _ events: CalendarEvent..., with preferences: Preferences = preferences(), from start: Date = monday,
    now: Date = monday
) -> [OpenDay] {
    SlotFinder(preferences: preferences, calendar: newYork).days(from: start, now: now, events: events)
}

/// Openings as "9:00" or, for ranges, "9:00-12:00", so failures are easy to read.
func clock(_ day: OpenDay?, ranges: Bool = false) -> [String] {
    func text(_ date: Date) -> String {
        let parts = newYork.dateComponents([.hour, .minute], from: date)
        return "\(parts.hour!):\(parts.minute! < 10 ? "0" : "")\(parts.minute!)"
    }
    return (day?.openings ?? []).map { ranges ? "\(text($0.start))-\(text($0.end))" : text($0.start) }
}
