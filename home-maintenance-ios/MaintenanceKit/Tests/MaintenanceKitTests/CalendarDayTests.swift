import Foundation
import Testing

@testable import MaintenanceKit

/// Shorthand: `d(20260131)`.
func d(_ key: Int) -> CalendarDay { CalendarDay(key: key)! }

@Suite struct CalendarDayTests {
    @Test func keyRoundTrips() {
        #expect(d(20260415) == CalendarDay(year: 2026, month: 4, day: 15))
        #expect(d(20260415).key == 20260415)
    }

    @Test(arguments: [0, 20260230, 20261301, 20260400, 20250229])
    func rejectsDaysThatDontExist(key: Int) {
        #expect(CalendarDay(key: key) == nil)
    }

    @Test func shortMonthsClampToTheirLastDay() {
        #expect(d(20260131).adding(1, .month) == d(20260228))
        #expect(d(20280131).adding(1, .month) == d(20280229))
        #expect(d(20280229).adding(1, .year) == d(20290228))
    }

    @Test func countsDaysAcrossYearsAndClockChanges() {
        #expect(d(20261225).days(until: d(20270101)) == 7)
        #expect(d(20260301).days(until: d(20260401)) == 31)
        #expect(d(20260401).days(until: d(20260301)) == -31)
    }

    /// Clocks skip midnight in some places: Beirut on 2026-03-29, Santiago on 2026-09-06.
    @Test(arguments: [
        ("America/Los_Angeles", 20260308), ("Asia/Beirut", 20260329), ("America/Santiago", 20260906),
        ("Pacific/Kiritimati", 20260101), ("Pacific/Pago_Pago", 20261231),
    ])
    func dateRoundTripsInEveryTimeZone(zone: String, key: Int) {
        let timeZone = TimeZone(identifier: zone)!
        #expect(CalendarDay(d(key).date(timeZone: timeZone), timeZone: timeZone) == d(key))
    }

    @Test func todayFollowsTheLocalTimeZone() {
        let instant = Date(timeIntervalSince1970: 1_767_227_400)  // 2026-01-01 00:30 UTC
        #expect(CalendarDay(instant, timeZone: .gmt) == d(20260101))
        #expect(CalendarDay(instant, timeZone: TimeZone(identifier: "America/New_York")!) == d(20251231))
    }
}
