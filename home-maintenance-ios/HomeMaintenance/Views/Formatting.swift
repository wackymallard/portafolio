import MaintenanceKit
import SwiftUI

extension CalendarDay {
    /// "Jan 14", with the year only when the day is far enough away to be unclear.
    func formatted(relativeTo today: CalendarDay) -> String {
        let style = Date.FormatStyle.dateTime.month(.abbreviated).day()
        return date().formatted(abs(today.days(until: self)) < 300 ? style : style.year())
    }

    var monthAndYear: String {
        date().formatted(.dateTime.month(.wide).year())
    }
}

extension MaintenanceTask {
    /// The one line that says where this task stands.
    func dueSummary(today: CalendarDay) -> String {
        guard let due else { return "Done" }
        if let snoozedUntil = schedule.snoozedUntil, schedule.isSnoozed(on: today) {
            return "Snoozed until \(snoozedUntil.formatted(relativeTo: today))"
        }
        let days = today.days(until: due)
        return days <= 7
            ? DueText.relative(daysUntilDue: days)
            : "Due \(due.formatted(relativeTo: today))"
    }

    func dueColor(today: CalendarDay) -> Color {
        guard let due, schedule.needsAttention(on: today) else { return .secondary }
        return due < today ? .overdue : .dueToday
    }
}

extension Color {
    static let overdue = Color("Overdue")
    static let dueToday = Color("DueToday")
    /// Darker than the accent color so white text stays readable on it in dark mode.
    static let buttonFill = Color("ButtonFill")
}

extension TaskCategory {
    var symbol: String {
        switch self {
        case .safety: "shield"
        case .heatingCooling: "thermometer.medium"
        case .plumbing: "drop"
        case .exterior: "house"
        case .kitchenLaundry: "washer"
        case .other: "wrench.and.screwdriver"
        }
    }
}
