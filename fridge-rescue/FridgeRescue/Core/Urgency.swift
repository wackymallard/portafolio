import Foundation

/// How soon a food needs eating. The cases are in the order the list shows them.
enum Urgency: Int, CaseIterable, Identifiable, Sendable {
    case expired, today, soon, thisWeek, later

    init(daysLeft: Int) {
        switch daysLeft {
        case ..<0: self = .expired
        case 0: self = .today
        case 1...3: self = .soon
        case 4...7: self = .thisWeek
        default: self = .later
        }
    }

    var id: Self { self }

    var title: String {
        switch self {
        case .expired: "Expired"
        case .today: "Use today"
        case .soon: "Next 3 days"
        case .thisWeek: "This week"
        case .later: "Later"
        }
    }

    /// For example "expires tomorrow" or "expired 2 days ago".
    static func phrase(daysLeft: Int) -> String {
        switch daysLeft {
        case ..<(-1): "expired \(-daysLeft) days ago"
        case -1: "expired yesterday"
        case 0: "expires today"
        case 1: "expires tomorrow"
        default: "expires in \(daysLeft) days"
        }
    }
}
