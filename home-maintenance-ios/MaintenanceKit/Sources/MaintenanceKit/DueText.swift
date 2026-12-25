/// The groups shown on the Upcoming screen, in order.
public enum DueGroup: Int, CaseIterable, Sendable {
    case overdue, today, nextSevenDays, nextThirtyDays, later

    public init(due: CalendarDay, today: CalendarDay) {
        switch today.days(until: due) {
        case ..<0: self = .overdue
        case 0: self = .today
        case 1...7: self = .nextSevenDays
        case 8...30: self = .nextThirtyDays
        default: self = .later
        }
    }

    public var title: String {
        switch self {
        case .overdue: "Overdue"
        case .today: "Today"
        case .nextSevenDays: "Next 7 days"
        case .nextThirtyDays: "Next 30 days"
        case .later: "Later"
        }
    }
}

public enum DueText {
    /// "3 days overdue", "Due today", "Due tomorrow", "Due in 5 days".
    public static func relative(daysUntilDue days: Int) -> String {
        switch days {
        case ..<0: "\(count(-days, "day")) overdue"
        case 0: "Due today"
        case 1: "Due tomorrow"
        default: "Due in \(count(days, "day"))"
        }
    }

    /// "1 day", "3 days".
    public static func count(_ value: Int, _ noun: String) -> String {
        value == 1 ? "1 \(noun)" : "\(value) \(noun)s"
    }
}
