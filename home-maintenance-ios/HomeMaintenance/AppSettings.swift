import Foundation
import MaintenanceKit

enum AppSettings {
    static let reminderMinutesKey = "reminderMinutes"
    static let overdueIntervalKey = "overdueInterval"
    static let southernHemisphereKey = "southernHemisphere"

    static func registerDefaults() {
        UserDefaults.standard.register(defaults: [
            reminderMinutesKey: TimeOfDay(hour: 9).minutesSinceMidnight,
            overdueIntervalKey: 3,
            southernHemisphereKey: isSouthern(region: Locale.current.region?.identifier),
        ])
    }

    static var reminders: ReminderSettings {
        let defaults = UserDefaults.standard
        let interval = defaults.integer(forKey: overdueIntervalKey)
        return ReminderSettings(
            time: TimeOfDay(minutesSinceMidnight: defaults.integer(forKey: reminderMinutesKey)),
            overdueInterval: interval > 0 ? interval : nil)
    }

    /// A first guess from the phone's region. The homeowner can change it in Settings.
    private static func isSouthern(region: String?) -> Bool {
        let regions: Set = [
            "AO", "AR", "AU", "BO", "BR", "BW", "CL", "FJ", "LS", "MG", "MU", "MW", "MZ",
            "NA", "NC", "NZ", "PE", "PY", "RE", "SZ", "UY", "ZA", "ZM", "ZW",
        ]
        return region.map(regions.contains) ?? false
    }
}
