import ReturnReminderCore
import SwiftUI

extension CalendarDay {
    /// "Fri, Jan 8", with the year added when the day is far enough away to be mistaken for another year's.
    var shortText: String {
        let style = Date.FormatStyle.dateTime.weekday(.abbreviated).month(.abbreviated).day()
        return noon.formatted(abs(CalendarDay(.now).days(until: self)) < 300 ? style : style.year())
    }

    /// Midday, so the day survives being shown or picked as a `Date`.
    var noon: Date { date(hour: 12) }
}

enum DeadlineText {
    /// Says where the deadline came from, so an estimate never looks like a fact.
    static func explanation(source: DeadlineSource, windowDays: Int?, store: StorePolicy?) -> String {
        let days = windowDays.map { $0 == 1 ? "1 day" : "\($0) days" } ?? ""
        switch source {
        case .printedDate:
            return "This date is printed on your receipt."
        case .printedWindow:
            return "Your receipt gives you \(days)."
        case .store:
            let name = store?.name ?? "This store"
            return ["Estimate: \(name) usually allows \(days).", store?.caveat, "Check your receipt or the store’s policy."]
                .compactMap { $0 }
                .joined(separator: " ")
        case .standard:
            return "Estimate: no return policy was found, so this uses your default of \(days). Check with the store."
        case .custom:
            return "You set this date."
        }
    }
}

/// How urgent a deadline is, which sets its color and wording.
enum Urgency {
    case soon, thisWeek, later, ended

    init(daysLeft: Int) {
        self = switch daysLeft {
        case ..<0: .ended
        case 0...2: .soon
        case 3...7: .thisWeek
        default: .later
        }
    }

    var color: Color {
        switch self {
        case .soon: .red
        case .thisWeek: .orange
        case .later: .accentColor
        case .ended: .secondary
        }
    }
}
