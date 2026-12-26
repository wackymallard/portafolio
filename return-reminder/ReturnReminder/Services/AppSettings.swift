import Foundation
import Observation
import ReturnReminderCore

@MainActor
@Observable
final class AppSettings {
    static let reminderChoices = [14, 7, 3, 1, 0]

    var daysBefore: Set<Int> { didSet { defaults.set(daysBefore.sorted(), forKey: "reminderDaysBefore") } }
    /// Minutes after midnight.
    var reminderMinute: Int { didSet { defaults.set(reminderMinute, forKey: "reminderMinute") } }
    /// Days to assume when neither the receipt nor the store gives a window.
    var standardWindow: Int { didSet { defaults.set(standardWindow, forKey: "standardWindow") } }

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        daysBefore = Set(defaults.array(forKey: "reminderDaysBefore") as? [Int] ?? [7, 1, 0])
        reminderMinute = defaults.object(forKey: "reminderMinute") as? Int ?? 9 * 60
        standardWindow = defaults.object(forKey: "standardWindow") as? Int ?? 30
    }

    var reminders: ReminderPreferences {
        ReminderPreferences(daysBefore: daysBefore, hour: reminderMinute / 60, minute: reminderMinute % 60)
    }
}
