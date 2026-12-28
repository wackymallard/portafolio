import Foundation

/// Turns the chosen openings into the text message.
public struct MessageWriter: Sendable {
    public var preferences: Preferences
    private let calendar: Calendar
    private let locale: Locale

    public init(preferences: Preferences, calendar: Calendar, locale: Locale) {
        self.preferences = preferences
        self.calendar = calendar
        self.locale = locale
    }

    /// Nil when there is nothing to offer. Days without openings are left out.
    public func message(offering days: [OpenDay]) -> String? {
        let lines = days.filter { !$0.openings.isEmpty }.map { day in
            let openings = day.openings.map(text).formatted(.list(type: .or, width: .standard).locale(locale))
            return "\(self.day(day.date)): \(openings)"
        }
        guard !lines.isEmpty else { return nil }
        return [preferences.greeting, lines.joined(separator: "\n"), preferences.closing]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
    }

    /// "Tue, Jan 5". Never "today" or "tomorrow", because the client may read it a day later.
    public func day(_ date: Date) -> String {
        plain(date.formatted(style.weekday(.abbreviated).month(.abbreviated).day()))
    }

    /// "9 AM" or "9 AM - 12 PM", depending on the style.
    public func text(_ opening: DateInterval) -> String {
        switch preferences.style {
        case .times: time(opening.start)
        case .ranges: "\(time(opening.start)) - \(time(opening.end))"
        }
    }

    /// "9 AM", "9:30 AM", or "09:00" on a 24-hour clock.
    public func time(_ date: Date) -> String {
        let is24Hour = locale.hourCycle == .zeroToTwentyThree || locale.hourCycle == .oneToTwentyFour
        let isOnTheHour = calendar.component(.minute, from: date) == 0
        return plain(date.formatted(isOnTheHour && !is24Hour ? style.hour() : style.hour().minute()))
    }

    private var style: Date.FormatStyle {
        Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
    }

    /// Dates and times come with special spaces, and one of those anywhere in an SMS cuts the
    /// room in each part from 160 characters to 70.
    private func plain(_ text: String) -> String {
        text.replacing("\u{202F}", with: " ").replacing("\u{A0}", with: " ")
    }
}
