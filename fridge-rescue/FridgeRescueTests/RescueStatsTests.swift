import Foundation
import Testing
@testable import FridgeRescue

struct RescueStatsTests {
    private let today = CalendarDay(key: 20261225)

    private func stats(_ history: [(Outcome, Int)]) -> RescueStats {
        RescueStats(
            history.map { (outcome: $0.0, on: today.adding(days: -$0.1).date(hour: 12, timeZone: .gmt)) },
            now: today.date(hour: 20, timeZone: .gmt), timeZone: .gmt
        )
    }

    @Test func countsOnlyTheLastThirtyDays() {
        let result = stats([(.eaten, 0), (.eaten, 5), (.eaten, 29), (.tossed, 2), (.tossed, 30), (.eaten, 90)])
        #expect(result.eaten == 3)
        #expect(result.tossed == 1)
        #expect(result.rescueRate == 0.75)
    }

    @Test func hasNoRateWithoutHistory() {
        #expect(stats([]).rescueRate == nil)
    }
}
