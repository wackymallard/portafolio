import Foundation

/// How much food was eaten and how much was thrown away over the last 30 days.
struct RescueStats: Equatable, Sendable {
    static let windowInDays = 30

    private(set) var eaten = 0
    private(set) var tossed = 0

    init(_ history: [(outcome: Outcome, on: Date)], now: Date, timeZone: TimeZone = .current) {
        let firstDay = CalendarDay(now, timeZone: timeZone).adding(days: 1 - Self.windowInDays)
        for entry in history where CalendarDay(entry.on, timeZone: timeZone) >= firstDay {
            switch entry.outcome {
            case .eaten: eaten += 1
            case .tossed: tossed += 1
            }
        }
    }

    /// The share of food that was eaten, from 0 to 1. `nil` when nothing has been logged.
    var rescueRate: Double? {
        let total = eaten + tossed
        return total == 0 ? nil : Double(eaten) / Double(total)
    }
}
