import SlotKit
import SwiftUI

/// Switches used by the UI tests. Release builds ignore them.
enum LaunchOptions {
    static var usesSampleCalendar: Bool { has("-sampleCalendar") }
    static var addsTestEvents: Bool { has("-addTestEvents") }
    /// The simulator can't send texts, so this shows the button a phone would have.
    static var showsTextButton: Bool { has("-showTextButton") }

    /// Nil keeps changes in memory only.
    static var settings: UserDefaults? { has("-temporarySettings") ? nil : .standard }

    /// Nil follows the phone's setting.
    static var colorScheme: ColorScheme? { has("-dark") ? .dark : has("-light") ? .light : nil }

    /// The sample calendar always starts on Monday, January 4, 2027 at 8:10 AM.
    static var now: Date {
        #if DEBUG
            if usesSampleCalendar { return SampleCalendar.now }
        #endif
        return Date()
    }

    static var calendar: any CalendarSource {
        #if DEBUG
            if usesSampleCalendar { return SampleCalendar() }
        #endif
        return PhoneCalendar()
    }

    private static func has(_ flag: String) -> Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains(flag)
        #else
            false
        #endif
    }
}

#if DEBUG
    struct SampleCalendar: CalendarSource {
        static let now = date(day: 4, hour: 8.0 + 10 / 60)

        let access = CalendarAccess.granted

        func requestAccess() async {}

        func calendars() async -> [CalendarInfo] {
            [
                CalendarInfo(id: "work", title: "Work", account: "Google", color: .blue),
                CalendarInfo(id: "home", title: "Home", account: "iCloud", color: .orange),
                CalendarInfo(id: "birthdays", title: "Birthdays", account: "Other", color: .gray),
            ]
        }

        func events(in interval: DateInterval) async -> [CalendarEvent] {
            [
                event("Shoot", day: 4, from: 9, to: 10.5),
                event("Lunch", day: 4, from: 12, to: 13, calendar: "home"),
                event("Editing", day: 4, from: 15, to: 16.5),
                event("Client call", day: 5, from: 10, to: 12),
                event("Dentist", day: 5, from: 13, to: 14, calendar: "home"),
                event("Conference", day: 6, from: 0, to: 24, allDay: true),
                event("Ana's birthday", day: 7, from: 0, to: 24, calendar: "birthdays", allDay: true, busy: false),
                event("Walkthrough", day: 7, from: 9, to: 10),
                event("School pickup", day: 7, from: 14, to: 15.5, calendar: "home"),
                event("Shoot", day: 8, from: 9, to: 12),
            ].filter { $0.start < interval.end && $0.end > interval.start }
        }

        private func event(
            _ title: String, day: Int, from start: Double, to end: Double, calendar: String = "work",
            allDay: Bool = false, busy: Bool = true
        ) -> CalendarEvent {
            CalendarEvent(
                title: title, calendarID: calendar, start: Self.date(day: day, hour: start),
                end: Self.date(day: day, hour: end), isAllDay: allDay, isBusy: busy)
        }

        private static func date(day: Int, hour: Double) -> Date {
            Calendar.current.date(from: DateComponents(year: 2027, month: 1, day: day))! + hour * 3600
        }
    }
#endif
