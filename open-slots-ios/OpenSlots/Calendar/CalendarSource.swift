import EventKit
import SlotKit
import SwiftUI

enum CalendarAccess {
    case notAsked, granted, denied
}

struct CalendarInfo: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let account: String
    let color: Color
}

protocol CalendarSource: Sendable {
    /// What the app may do now, without asking.
    var access: CalendarAccess { get }
    func requestAccess() async
    func calendars() async -> [CalendarInfo]
    func events(in interval: DateInterval) async -> [CalendarEvent]
}

/// The calendars on the phone, including the Google, Outlook and other accounts added to it.
actor PhoneCalendar: CalendarSource {
    private let store = EKEventStore()

    nonisolated var access: CalendarAccess {
        switch EKEventStore.authorizationStatus(for: .event) {
        case .fullAccess: .granted
        case .notDetermined: .notAsked
        // Includes "Add Events Only", which can't read anything.
        default: .denied
        }
    }

    func requestAccess() async {
        // An error means the same as "no", and `access` reports that.
        _ = try? await store.requestFullAccessToEvents()
        // The store was opened without access, so make it look again.
        store.reset()
    }

    func calendars() -> [CalendarInfo] {
        store.calendars(for: .event).map {
            CalendarInfo(
                id: $0.calendarIdentifier, title: $0.title, account: $0.source?.title ?? "",
                color: Color(cgColor: $0.cgColor))
        }
    }

    func events(in interval: DateInterval) -> [CalendarEvent] {
        let predicate = store.predicateForEvents(withStart: interval.start, end: interval.end, calendars: nil)
        return store.events(matching: predicate).map {
            CalendarEvent(
                title: $0.title ?? "", calendarID: $0.calendar?.calendarIdentifier ?? "",
                start: $0.startDate, end: $0.endDate, isAllDay: $0.isAllDay, isBusy: $0.isBusy)
        }
    }

    #if DEBUG
        /// For the UI test that reads the simulator's real calendar. Every day gets an event from
        /// 9 to 11 AM, and one from 1 to 2 PM that is marked as free.
        func addTestEvents() throws {
            let calendar = Calendar.current
            let today = calendar.startOfDay(for: Date())
            let title = "Open Slots test"
            let weeks = store.predicateForEvents(withStart: today, end: today + 21 * 86_400, calendars: nil)
            for event in store.events(matching: weeks) where event.title == title {
                try store.remove(event, span: .thisEvent, commit: false)
            }
            for offset in 0..<14 {
                let date = calendar.date(byAdding: .day, value: offset, to: today)!
                for (start, end, availability) in [(9, 11, EKEventAvailability.busy), (13, 14, .free)] {
                    let event = EKEvent(eventStore: store)
                    event.title = title
                    event.calendar = store.defaultCalendarForNewEvents
                    event.startDate = calendar.date(bySettingHour: start, minute: 0, second: 0, of: date)
                    event.endDate = calendar.date(bySettingHour: end, minute: 0, second: 0, of: date)
                    event.availability = availability
                    try store.save(event, span: .thisEvent, commit: false)
                }
            }
            try store.commit()
        }
    #endif
}

extension EKEvent {
    fileprivate var isBusy: Bool {
        let isDeclined = attendees?.contains { $0.isCurrentUser && $0.participantStatus == .declined } ?? false
        if status == .canceled || isDeclined { return false }
        return switch availability {
        case .free: false
        // Birthdays, holidays and other calendars that don't say. Their all-day events are usually just notes.
        case .notSupported: !isAllDay
        default: true
        }
    }
}
