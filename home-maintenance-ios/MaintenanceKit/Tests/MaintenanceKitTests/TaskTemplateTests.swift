import Testing

@testable import MaintenanceKit

@Suite struct TaskTemplateTests {
    func template(_ id: String) -> TaskTemplate { TaskTemplate.all.first { $0.id == id }! }

    @Test func idsAndTitlesAreUnique() {
        #expect(Set(TaskTemplate.all.map(\.id)).count == TaskTemplate.all.count)
        #expect(Set(TaskTemplate.all.map(\.title)).count == TaskTemplate.all.count)
    }

    @Test func seasonalTasksStartInTheNextMatchingMonth() {
        let gutters = template("gutters")
        #expect(gutters.firstDue(from: d(20261225), southernHemisphere: false) == d(20270501))
        #expect(gutters.firstDue(from: d(20260601), southernHemisphere: false) == d(20261101))
        #expect(gutters.firstDue(from: d(20260501), southernHemisphere: false) == d(20261101))
    }

    @Test func seasonsFlipInTheSouthernHemisphere() {
        let faucets = template("faucets")
        #expect(faucets.firstDue(from: d(20261225), southernHemisphere: false) == d(20271001))
        #expect(faucets.firstDue(from: d(20261225), southernHemisphere: true) == d(20270401))
    }

    @Test func everyFirstDueDateIsInTheFuture() {
        for month in 1...12 {
            let today = CalendarDay(year: 2026, month: month, day: 1)
            for template in TaskTemplate.all {
                for south in [true, false] {
                    #expect(template.firstDue(from: today, southernHemisphere: south) > today)
                }
            }
        }
    }

    @Test func dueTextAndGroupsAgree() {
        let today = d(20260110)
        #expect(DueGroup(due: d(20260109), today: today) == .overdue)
        #expect(DueGroup(due: d(20260110), today: today) == .today)
        #expect(DueGroup(due: d(20260117), today: today) == .nextSevenDays)
        #expect(DueGroup(due: d(20260118), today: today) == .nextThirtyDays)
        #expect(DueGroup(due: d(20260210), today: today) == .later)
        #expect(DueText.relative(daysUntilDue: -1) == "1 day overdue")
        #expect(DueText.relative(daysUntilDue: 1) == "Due tomorrow")
        #expect(RepeatRule(every: 1, .month).summary == "Every month")
        #expect(RepeatRule(every: 6, .week).summary == "Every 6 weeks")
    }
}
