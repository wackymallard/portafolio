import Observation
import SlotKit
import SwiftUI

@MainActor @Observable
final class AppModel {
    private(set) var access: CalendarAccess
    private(set) var calendars: [CalendarInfo] = []
    private(set) var days: [OpenDay] = []
    private(set) var hasLoaded = false
    private(set) var now: Date

    var preferences: Preferences {
        didSet {
            guard preferences != oldValue else { return }
            LaunchOptions.settings?.set(preferences.saved, forKey: Self.preferencesKey)

            var reworded = oldValue
            reworded.greeting = preferences.greeting
            reworded.closing = preferences.closing
            guard preferences != reworded else { return }
            // The openings are different now. Days the user cleared stay cleared.
            choices = choices.filter { $0.value.isEmpty }
            findOpenings()
        }
    }

    /// The days the user has touched, with the openings they left on. The app never adds an
    /// opening to one of these days by itself.
    private var choices: [Date: Set<Date>] = [:]
    /// Nil until the user picks a later day than today.
    private var chosenStart: Date?
    private var events: [CalendarEvent] = []
    private let source: any CalendarSource

    private static let preferencesKey = "preferences"

    init(source: any CalendarSource) {
        self.source = source
        access = source.access
        now = LaunchOptions.now
        preferences = LaunchOptions.settings?.data(forKey: Self.preferencesKey).map(Preferences.init(saved:)) ?? Preferences()
    }

    // MARK: Reading the calendar

    var today: Date { Calendar.current.startOfDay(for: now) }

    var startDate: Date {
        get { max(chosenStart ?? today, today) }
        set {
            chosenStart = Calendar.current.startOfDay(for: newValue)
            Task { await refresh() }
        }
    }

    func connect() async {
        await source.requestAccess()
        await refresh()
        #if DEBUG
            if LaunchOptions.addsTestEvents, let phone = source as? PhoneCalendar {
                do { try await phone.addTestEvents() } catch { print("Couldn't add the test events: \(error)") }
            }
        #endif
    }

    func refresh() async {
        access = source.access
        now = LaunchOptions.now
        guard access == .granted else { return }

        let start = startDate
        // Enough for the longest look ahead, so changing it doesn't need another read.
        let end = Calendar.current.date(byAdding: .day, value: 16, to: start)!
        let events = await source.events(in: DateInterval(start: start, end: end))
        let calendars = await source.calendars()
        // The user may have picked another day in the meantime, and that read should win.
        guard start == startDate else { return }

        self.events = events
        self.calendars = calendars.sorted {
            "\($0.account) \($0.title)".localizedStandardCompare("\($1.account) \($1.title)") == .orderedAscending
        }
        findOpenings()
        hasLoaded = true
    }

    private func findOpenings() {
        days = finder.days(from: startDate, now: now, events: events)
    }

    private var finder: SlotFinder {
        SlotFinder(preferences: preferences, calendar: .current)
    }

    // MARK: Choosing what to offer

    func picks(for day: OpenDay) -> [DateInterval] {
        guard let chosen = choices[day.date] else { return finder.suggestions(for: day) }
        return day.openings.filter { chosen.contains(key($0)) }
    }

    func toggle(_ opening: DateInterval, on day: OpenDay) {
        var chosen = Set(picks(for: day).map(key))
        if chosen.remove(key(opening)) == nil { chosen.insert(key(opening)) }
        choices[day.date] = chosen
    }

    func clear(_ day: OpenDay) {
        choices[day.date] = []
    }

    func restoreSuggestions(for day: OpenDay) {
        choices[day.date] = nil
    }

    /// The end of a range of free time stays the same as time passes. Its start doesn't.
    private func key(_ opening: DateInterval) -> Date {
        preferences.style == .ranges ? opening.end : opening.start
    }

    // MARK: The message

    var writer: MessageWriter {
        MessageWriter(preferences: preferences, calendar: .current, locale: .current)
    }

    var message: String? {
        writer.message(
            offering: days.map { day in
                var offered = day
                offered.openings = picks(for: day)
                return offered
            })
    }
}
