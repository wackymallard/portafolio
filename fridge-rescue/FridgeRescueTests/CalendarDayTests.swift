import Foundation
import Testing
@testable import FridgeRescue

struct CalendarDayTests {
    @Test func countsDaysAcrossMonthsYearsAndLeapDays() {
        #expect(CalendarDay(year: 2026, month: 12, day: 30).adding(days: 3) == CalendarDay(year: 2027, month: 1, day: 2))
        #expect(CalendarDay(year: 2028, month: 2, day: 28).adding(days: 1) == CalendarDay(year: 2028, month: 2, day: 29))
        #expect(CalendarDay(year: 2027, month: 1, day: 2).adding(days: -3) == CalendarDay(year: 2026, month: 12, day: 30))
        #expect(CalendarDay(key: 20261225).days(until: CalendarDay(key: 20270101)) == 7)
        #expect(CalendarDay(key: 20261225).days(until: CalendarDay(key: 20261223)) == -2)
    }

    @Test func daylightSavingDoesNotLoseADay() {
        // Clocks go forward in Madrid on 28 March 2027, so that day is only 23 hours long.
        #expect(CalendarDay(key: 20270327).days(until: CalendarDay(key: 20270329)) == 2)
    }

    @Test func sameMomentIsADifferentDayAroundTheWorld() {
        let lateEveningUTC = CalendarDay(key: 20261225).date(hour: 23, minute: 30, timeZone: .gmt)
        #expect(CalendarDay(lateEveningUTC, timeZone: .gmt).key == 20261225)
        #expect(CalendarDay(lateEveningUTC, timeZone: TimeZone(identifier: "Europe/Madrid")!).key == 20261226)
        #expect(CalendarDay(lateEveningUTC, timeZone: TimeZone(identifier: "America/New_York")!).key == 20261225)
    }

    @Test(arguments: [(-2, Urgency.expired), (-1, .expired), (0, .today), (1, .soon), (3, .soon), (4, .thisWeek), (7, .thisWeek), (8, .later)])
    func urgencyBoundaries(daysLeft: Int, expected: Urgency) {
        #expect(Urgency(daysLeft: daysLeft) == expected)
    }

    @Test func phrases() {
        #expect([-2, -1, 0, 1, 5].map(Urgency.phrase) == [
            "expired 2 days ago", "expired yesterday", "expires today", "expires tomorrow", "expires in 5 days",
        ])
    }
}
