import Foundation
import VaultKit

enum AppSettings {
    static let reminderMinutesKey = "reminderMinutes"
    static let leadDaysKey = "leadDays"

    static func registerDefaults() {
        UserDefaults.standard.register(defaults: [
            reminderMinutesKey: TimeOfDay(hour: 9).minutesSinceMidnight,
            leadDaysKey: LeadDays.standard.rawValue,
        ])
    }

    static var reminders: ReminderSettings {
        let defaults = UserDefaults.standard
        return ReminderSettings(
            time: TimeOfDay(minutesSinceMidnight: defaults.integer(forKey: reminderMinutesKey)),
            leadDays: LeadDays(rawValue: defaults.string(forKey: leadDaysKey) ?? "").days)
    }

    /// Whether 03/04 means 3 April in the phone's region.
    static var dayComesFirst: Bool {
        let format = DateFormatter.dateFormat(fromTemplate: "dM", options: 0, locale: .current) ?? "Md"
        guard let day = format.firstIndex(of: "d"), let month = format.firstIndex(of: "M") else { return false }
        return day < month
    }

    static var currency: String { Locale.current.currency?.identifier ?? "USD" }
}

/// How many days before a warranty ends to send reminders, stored as text such as "30,7".
struct LeadDays: RawRepresentable, Equatable {
    static let options = [90, 30, 7, 0]
    static let standard = LeadDays(days: [30, 7])

    var days: Set<Int>

    init(days: Set<Int>) { self.days = days }

    init(rawValue: String) {
        days = Set(rawValue.split(separator: ",").compactMap { Int($0) })
    }

    var rawValue: String {
        days.sorted(by: >).map(String.init).joined(separator: ",")
    }
}
