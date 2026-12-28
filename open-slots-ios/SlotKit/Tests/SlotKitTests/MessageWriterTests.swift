import Foundation
import Testing

@testable import SlotKit

@Suite struct MessageWriterTests {
    private func write(_ preferences: Preferences, locale: String = "en_US", _ events: CalendarEvent...) -> String? {
        let days = SlotFinder(preferences: preferences, calendar: newYork).days(from: monday, now: monday, events: events)
        return MessageWriter(preferences: preferences, calendar: newYork, locale: Locale(identifier: locale))
            .message(offering: days)
    }

    @Test func wholeMessage() {
        let message = write(
            preferences { $0.daysAhead = 3 },
            event("2027-01-04 10:00", "2027-01-04 13:30"),
            event("2027-01-04 15:30", "2027-01-04 17:00"),
            event("2027-01-05 00:00", "2027-01-06 00:00", allDay: true),
            event("2027-01-06 09:00", "2027-01-06 16:00"))
        #expect(
            message == """
                Hi! Here are my next openings:

                Mon, Jan 4: 9 AM, 1:30 PM, or 2:30 PM
                Wed, Jan 6: 4 PM

                Which one works best for you?
                """)
    }

    @Test func ranges() {
        let message = write(
            preferences { $0.style = .ranges; $0.greeting = ""; $0.closing = "  \n" },
            event("2027-01-04 12:00", "2027-01-04 14:00"))
        #expect(message == "Mon, Jan 4: 9 AM - 12 PM or 2 PM - 5 PM")
    }

    @Test func nothingToOffer() {
        #expect(write(preferences(), event("2027-01-04 08:00", "2027-01-04 18:00")) == nil)
    }

    @Test func twentyFourHourClock() {
        let message = write(
            preferences { $0.greeting = ""; $0.closing = "" }, locale: "en_GB",
            event("2027-01-04 10:00", "2027-01-04 15:30"))
        // Whether the date has a comma depends on the system's version.
        #expect(message?.hasSuffix(" 4 Jan: 09:00 or 15:30") == true)
    }

    /// One character outside this set makes a carrier send the whole text at 70 characters
    /// a part instead of 160.
    @Test(arguments: Preferences.Style.allCases)
    func defaultWordingFitsTheBasicSMSAlphabet(style: Preferences.Style) throws {
        let message = try #require(write(preferences { $0.style = style; $0.daysAhead = 7 }))
        #expect(message.filter { !$0.isASCII }.isEmpty)
    }
}

@Suite struct PreferencesTests {
    @Test func savedPreferencesComeBack() {
        var changed = Preferences()
        changed.length = 45
        changed.style = .ranges
        changed.week[6] = WorkDay(start: 600, end: 840)
        changed.ignoredCalendars = ["birthdays"]
        #expect(Preferences(saved: changed.saved) == changed)
    }

    @Test func preferencesFromAnOlderVersionKeepWhatTheyHave() {
        var expected = Preferences()
        expected.length = 30
        #expect(Preferences(saved: Data(#"{"length": 30}"#.utf8)) == expected)
    }

    @Test func unreadablePreferencesFallBackToTheDefaults() {
        #expect(Preferences(saved: Data("nope".utf8)) == Preferences())
        #expect(Preferences(saved: Data(#"{"week": []}"#.utf8)) == Preferences())
    }
}
