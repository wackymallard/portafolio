import Foundation

/// When reminders arrive. Stored in `UserDefaults` as text such as `on;09:00;0,1,3`.
struct ReminderSettings: Hashable, Sendable {
    static let storageKey = "reminderSettings"
    static let leadDayChoices = [0, 1, 2, 3, 7]

    var isOn = true
    var hour = 9
    var minute = 0
    /// How many days before the expiry date to remind. `0` is the expiry date itself.
    var leadDays: Set<Int> = [0, 1, 3]

    static func leadDayName(_ days: Int) -> String {
        switch days {
        case 0: "On the day"
        case 1: "1 day before"
        case 7: "1 week before"
        default: "\(days) days before"
        }
    }
}

extension ReminderSettings: RawRepresentable {
    init?(rawValue: String) {
        let parts = rawValue.split(separator: ";", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0] == "on" || parts[0] == "off" else { return nil }
        let time = parts[1].split(separator: ":").compactMap { Int($0) }
        guard time.count == 2, (0...23).contains(time[0]), (0...59).contains(time[1]) else { return nil }

        isOn = parts[0] == "on"
        hour = time[0]
        minute = time[1]
        leadDays = Set(parts[2].split(separator: ",").compactMap { Int($0) }.filter { $0 >= 0 })
    }

    var rawValue: String {
        let days = leadDays.sorted().map(String.init).joined(separator: ",")
        return "\(isOn ? "on" : "off");\(hour):\(minute);\(days)"
    }
}
