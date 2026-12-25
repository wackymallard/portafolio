import Testing

@testable import MaintenanceKit

@Suite struct TaskScheduleTests {
    @Test func completionBasedRepeatCountsFromTheDayItWasDone() {
        var filter = TaskSchedule(due: d(20260301), rule: .init(every: 3, .month))
        filter.complete(on: d(20260320))
        #expect(filter.due == d(20260620))
    }

    @Test func calendarBasedRepeatKeepsItsSeasonWhenDoneLate() {
        var faucets = TaskSchedule(due: d(20261001), rule: .init(every: 1, .year, from: .calendar))
        faucets.complete(on: d(20261225))
        #expect(faucets.due == d(20271001))
    }

    @Test func calendarBasedRepeatDoneEarlyMovesPastTheCurrentDueDate() {
        var faucets = TaskSchedule(due: d(20261001), rule: .init(every: 1, .year, from: .calendar))
        faucets.complete(on: d(20260915))
        #expect(faucets.due == d(20271001))
    }

    @Test func calendarBasedRepeatSkipsMissedDatesInsteadOfPilingUp() {
        var gutters = TaskSchedule(due: d(20240501), rule: .init(every: 6, .month, from: .calendar))
        gutters.complete(on: d(20260110))
        #expect(gutters.due == d(20260501))
    }

    @Test func doneOnTheNextDueDateMovesToTheOneAfter() {
        var task = TaskSchedule(due: d(20260101), rule: .init(every: 1, .month, from: .calendar))
        task.complete(on: d(20260201))
        #expect(task.due == d(20260301))
    }

    @Test func monthEndDoesNotDrift() {
        var task = TaskSchedule(due: d(20260131), rule: .init(every: 1, .month, from: .calendar))
        task.complete(on: d(20260131))
        #expect(task.due == d(20260228))
        task.complete(on: d(20260228))
        #expect(task.due == d(20260331))
    }

    @Test func oneTimeTaskFinishes() {
        var task = TaskSchedule(due: d(20260131), rule: nil)
        task.complete(on: d(20260130))
        #expect(task.due == nil)
        #expect(!task.needsAttention(on: d(20270101)))
    }

    @Test func snoozeHidesUntilThatDayAndCompletingClearsIt() {
        var task = TaskSchedule(due: d(20260110), rule: .init(every: 1, .month))
        task.snooze(until: d(20260115))
        #expect(!task.needsAttention(on: d(20260114)))
        #expect(task.needsAttention(on: d(20260115)))
        #expect(task.due == d(20260110))
        task.complete(on: d(20260114))
        #expect(task.snoozedUntil == nil)
    }

    @Test func editingOnlyTheRuleRestartsFromTheVisibleDueDate() {
        var task = TaskSchedule(due: d(20260101), rule: .init(every: 1, .month))
        task.complete(on: d(20260120))
        task.reschedule(due: d(20260220), rule: .init(every: 1, .month, from: .calendar))
        task.complete(on: d(20260220))
        #expect(task.due == d(20260320))
    }

    @Test func savingWithoutChangesKeepsAnchorAndSnooze() {
        let rule = RepeatRule(every: 1, .month, from: .calendar)
        var task = TaskSchedule(due: d(20260131), rule: rule)
        task.complete(on: d(20260131))
        task.snooze(until: d(20260305))
        let before = task
        task.reschedule(due: d(20260228), rule: rule)
        #expect(task == before)
    }

    @Test func movingTheDateClearsTheSnooze() {
        var task = TaskSchedule(due: d(20260110), rule: nil)
        task.snooze(until: d(20260115))
        task.reschedule(due: d(20260301), rule: nil)
        #expect(task.snoozedUntil == nil)
        #expect(task.due == d(20260301))
    }
}
