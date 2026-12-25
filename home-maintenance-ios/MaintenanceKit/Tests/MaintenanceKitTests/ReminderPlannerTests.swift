import Foundation
import Testing

@testable import MaintenanceKit

@Suite struct ReminderPlannerTests {
    let settings = ReminderSettings(time: .init(hour: 9), overdueInterval: 3)
    let morning = TimeOfDay(hour: 7)
    let evening = TimeOfDay(hour: 20)

    func task(due: Int, lead: Int = 0, snoozedUntil: Int? = nil) -> RemindableTask {
        var schedule = TaskSchedule(due: d(due), rule: .init(every: 1, .month))
        if let snoozedUntil { schedule.snooze(until: d(snoozedUntil)) }
        return RemindableTask(id: UUID(), title: "Task \(due)", schedule: schedule, leadDays: lead)
    }

    func days(_ reminders: [Reminder]) -> [Int] { reminders.map(\.day.key) }

    @Test func headsUpThenDueDayThenNudges() {
        let plan = ReminderPlanner.plan(
            [task(due: 20260120, lead: 7)], settings: settings, today: d(20260101), now: morning, limit: 4)
        #expect(days(plan) == [20260113, 20260120, 20260123, 20260126])
        #expect(plan.map(\.body) == ["Due in 7 days", "Due today", "3 days overdue", "6 days overdue"])
    }

    @Test func dueTodayRemindsTodayOnlyIfTheTimeIsStillAhead() {
        let tasks = [task(due: 20260101)]
        let before = ReminderPlanner.plan(tasks, settings: settings, today: d(20260101), now: morning)
        let after = ReminderPlanner.plan(tasks, settings: settings, today: d(20260101), now: evening)
        let exactly = ReminderPlanner.plan(tasks, settings: settings, today: d(20260101), now: .init(hour: 9))
        #expect(before.first?.day == d(20260101))
        #expect(after.first?.day == d(20260104))
        #expect(exactly.first?.day == d(20260104))
    }

    @Test func longOverdueTasksKeepGettingNudges() {
        let plan = ReminderPlanner.plan(
            [task(due: 20250101)], settings: settings, today: d(20260101), now: morning)
        // 365 days overdue: the next multiple of 3 is 366.
        #expect(plan.first?.day == d(20260102))
        #expect(plan.first?.body == "366 days overdue")
        #expect(plan.count == ReminderPlanner.limit)
    }

    @Test func nudgeLandingTodayIsKept() {
        let plan = ReminderPlanner.plan(
            [task(due: 20260101)], settings: settings, today: d(20260107), now: morning, limit: 2)
        #expect(days(plan) == [20260107, 20260110])
    }

    @Test func nudgesCanBeTurnedOff() {
        let off = ReminderSettings(time: .init(hour: 9), overdueInterval: nil)
        let plan = ReminderPlanner.plan(
            [task(due: 20260120, lead: 7), task(due: 20251201)],
            settings: off, today: d(20260101), now: morning)
        #expect(days(plan) == [20260113, 20260120])
    }

    @Test func snoozeSilencesEverythingUntilThatDay() {
        let plan = ReminderPlanner.plan(
            [task(due: 20260101, snoozedUntil: 20260109)],
            settings: settings, today: d(20260102), now: morning, limit: 3)
        #expect(days(plan) == [20260109, 20260112, 20260115])
    }

    @Test func snoozeStillRemindsWithNudgesOff() {
        let off = ReminderSettings(time: .init(hour: 9), overdueInterval: nil)
        let plan = ReminderPlanner.plan(
            [task(due: 20260101, snoozedUntil: 20260103)],
            settings: off, today: d(20260102), now: evening)
        #expect(days(plan) == [20260103])
    }

    /// Re-planning after the snooze day must keep the dates already promised.
    @Test func nudgesStayPutWhenReplannedAfterASnooze() {
        let tasks = [task(due: 20260101, snoozedUntil: 20260103)]
        let early = ReminderPlanner.plan(tasks, settings: settings, today: d(20260102), now: morning, limit: 4)
        let late = ReminderPlanner.plan(tasks, settings: settings, today: d(20260104), now: morning, limit: 3)
        #expect(days(early) == [20260103, 20260106, 20260109, 20260112])
        #expect(days(late) == Array(days(early).dropFirst()))
    }

    @Test func aLongSnoozeStillGetsNudgesAfterwards() {
        let daily = ReminderSettings(time: .init(hour: 9), overdueInterval: 1)
        let plan = ReminderPlanner.plan(
            [task(due: 20260101, snoozedUntil: 20270101)], settings: daily, today: d(20260102), now: morning)
        #expect(plan.first?.day == d(20270101))
        #expect(plan.count == ReminderPlanner.limit)
    }

    @Test func finishedTasksAreSilent() {
        var schedule = TaskSchedule(due: d(20260101), rule: nil)
        schedule.complete(on: d(20260101))
        let done = RemindableTask(id: UUID(), title: "Done", schedule: schedule, leadDays: 7)
        #expect(ReminderPlanner.plan([done], settings: settings, today: d(20260101), now: morning).isEmpty)
    }

    /// The case that would silently lose reminders: many tasks, and one overdue task whose
    /// daily nudges could take every slot iOS allows.
    @Test func overdueNudgesNeverCrowdOutAnotherTasksDueDay() {
        let daily = ReminderSettings(time: .init(hour: 9), overdueInterval: 1)
        let tasks = [task(due: 20251231)] + (1...29).map { task(due: 20261200 + $0, lead: 14) }
        let plan = ReminderPlanner.plan(tasks, settings: daily, today: d(20260101), now: morning)
        #expect(plan.count == ReminderPlanner.limit)
        for task in tasks.dropFirst() {
            let kinds = plan.filter { $0.taskID == task.id }.map(\.daysUntilDue)
            #expect(kinds.contains(14) && kinds.contains(0))
        }
    }

    @Test func neverPlansMoreThanTheLimitAndIDsAreUnique() {
        let tasks = (0..<100).map { task(due: d(20260101).adding($0, .day).key, lead: 3) }
        let plan = ReminderPlanner.plan(tasks, settings: settings, today: d(20260101), now: morning)
        #expect(plan.count == ReminderPlanner.limit)
        #expect(Set(plan.map(\.id)).count == plan.count)
        #expect(days(plan) == days(plan).sorted())
    }

    @Test func deliveredRemindersStayUntilDoneOrSnoozed() {
        let task = task(due: 20260120, lead: 7)
        #expect(!task.hasCurrentReminder(on: d(20260112)))
        #expect(task.hasCurrentReminder(on: d(20260113)))
        #expect(task.hasCurrentReminder(on: d(20260201)))
        #expect(!self.task(due: 20260120, snoozedUntil: 20260125).hasCurrentReminder(on: d(20260121)))
    }

    @Test func badgeCountsWhatWillNeedDoingThatDay() {
        let plan = ReminderPlanner.plan(
            [task(due: 20260101), task(due: 20260104), task(due: 20260101, snoozedUntil: 20260201)],
            settings: settings, today: d(20260101), now: morning, limit: 5)
        #expect(plan.first { $0.day == d(20260101) }?.badge == 1)
        #expect(plan.first { $0.day == d(20260104) }?.badge == 2)
    }
}
