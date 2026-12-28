import Foundation

/// Everything the user can adjust. Durations are in minutes.
public struct Preferences: Codable, Hashable, Sendable {
    /// How openings are written: "9 AM, 11 AM or 2 PM", or "9 AM - 12 PM or 2 PM - 5 PM".
    public enum Style: String, Codable, Sendable, CaseIterable {
        case times, ranges
    }

    public var length = 60
    public var daysAhead = 7
    public var style = Style.times

    /// Seven days, Sunday first, like `Calendar`'s weekday numbers.
    public var week = [WorkDay(isOn: false)] + Array(repeating: WorkDay(), count: 5) + [WorkDay(isOn: false)]

    /// Kept free before and after every event, and between the offered times.
    public var gap = 0
    /// How soon the first offered time may be.
    public var notice = 120
    /// Times start at multiples of this within the hour, so it must divide 60.
    public var startEvery = 30
    /// How many times to suggest for each day. Zero suggests all of them.
    public var timesPerDay = 3

    public var greeting = "Hi! Here are my next openings:"
    public var closing = "Which one works best for you?"

    /// Calendars that don't make the user busy. New calendars count until they're added here.
    public var ignoredCalendars: Set<String> = []

    public init() {}
}

public struct WorkDay: Codable, Hashable, Sendable {
    public var isOn: Bool
    /// Minutes after midnight.
    public var start: Int
    /// Minutes after midnight. At or before `start` means the next day, so 0 is midnight tonight.
    public var end: Int

    public init(isOn: Bool = true, start: Int = 9 * 60, end: Int = 17 * 60) {
        self.isOn = isOn
        self.start = start
        self.end = end
    }

    public var endsNextDay: Bool { end <= start }
}

extension Preferences {
    /// Reads saved preferences on top of the defaults, so a setting added in a later version
    /// doesn't make the older ones unreadable.
    public init(saved: Data) {
        self.init()
        guard
            let old = try? JSONSerialization.jsonObject(with: saved) as? [String: Any],
            let defaults = try? JSONSerialization.jsonObject(with: JSONEncoder().encode(self)) as? [String: Any],
            let merged = try? JSONSerialization.data(withJSONObject: defaults.merging(old) { $1 }),
            let preferences = try? JSONDecoder().decode(Preferences.self, from: merged),
            preferences.week.count == 7
        else { return }
        self = preferences
    }

    public var saved: Data {
        // Only numbers, text and lists, which always encode.
        try! JSONEncoder().encode(self)
    }
}
