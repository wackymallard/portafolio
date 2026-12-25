import Foundation
import Testing
@testable import FridgeRescue

struct ReminderPlannerTests {
    private let zone = TimeZone(identifier: "Europe/Madrid")!
    private let today = CalendarDay(key: 20261225)

    private func moment(_ day: CalendarDay, _ hour: Int, _ minute: Int = 0) -> Date {
        day.date(hour: hour, minute: minute, timeZone: zone)
    }

    private func food(_ name: String, in days: Int, trackedSince: Date? = nil) -> ReminderCandidate {
        ReminderCandidate(name: name, expiry: today.adding(days: days), trackedSince: trackedSince ?? moment(today, 8))
    }

    private func plan(
        _ foods: [ReminderCandidate], lead: Set<Int> = [0, 1, 3], now: Date? = nil
    ) -> [PlannedReminder] {
        ReminderPlanner.plan(foods, settings: ReminderSettings(leadDays: lead), now: now ?? moment(today, 8), timeZone: zone)
    }

    @Test func remindsOnEachChosenDay() {
        let reminders = plan([food("Milk", in: 5)])
        #expect(reminders.map(\.day) == [2, 4, 5].map(today.adding(days:)))
        #expect(reminders.map(\.title) == ["Milk expires in 3 days", "Milk expires tomorrow", "Milk expires today"])
        #expect(reminders.allSatisfy { $0.hour == 9 && $0.minute == 0 })
    }

    @Test func combinesFoodsDueOnTheSameDay() {
        let reminders = plan([food("Spinach", in: 3), food("Milk", in: 0), food("Eggs", in: 0), food("Yogurt", in: 1)])
        #expect(reminders.first?.title == "4 foods to rescue")
        #expect(reminders.first?.body == "Today: Eggs, Milk. Tomorrow: Yogurt. In 3 days: Spinach.")
        #expect(Set(reminders.map(\.id)).count == reminders.count)
    }

    @Test func shortensLongLists() {
        let reminders = plan(["A", "B", "C", "D", "E", "F"].map { food($0, in: 0) })
        #expect(reminders.first?.body == "Today: A, B, C, D and 2 more.")
    }

    @Test func skipsRemindersAlreadyDue() {
        let reminders = plan([food("Milk", in: 1)], now: moment(today, 9))
        #expect(reminders.map(\.day) == [today.adding(days: 1)])
    }

    @Test func remindsAtNextChanceWhenAddedTooLate() {
        let addedAtLunch = moment(today, 13)
        let late = food("Fish", in: 2, trackedSince: addedAtLunch)
        #expect(plan([late], lead: [3], now: addedAtLunch).map(\.title) == ["Fish expires tomorrow"])

        // The catch-up reminder fires once. Opening the app afterwards must not schedule another.
        #expect(plan([late], lead: [3], now: moment(today.adding(days: 1), 10)).isEmpty)
    }

    @Test func doesNotNagAfterTheChosenDay() {
        let milk = food("Milk", in: 5)
        #expect(plan([milk], lead: [3], now: moment(today.adding(days: 2), 10)).isEmpty)
    }

    @Test func staysSilentWhenThereIsNothingToSay() {
        #expect(plan([]).isEmpty)
        #expect(plan([food("Old ham", in: -2)]).isEmpty)
        #expect(plan([food("Milk", in: 5)], lead: []).isEmpty)
        let off = ReminderSettings(isOn: false)
        #expect(ReminderPlanner.plan([food("Milk", in: 5)], settings: off, now: moment(today, 8), timeZone: zone).isEmpty)
        // Added this afternoon and expires today: this morning's reminder time has gone.
        #expect(plan([food("Sushi", in: 0, trackedSince: moment(today, 15))], now: moment(today, 15)).isEmpty)
    }

    @Test func staysUnderTheSystemLimitAndKeepsTheSoonest() {
        let reminders = plan((1...300).map { food("Food \($0)", in: $0) })
        #expect(reminders.count == ReminderPlanner.maxPending)
        #expect(reminders.first?.day == today)
        #expect(reminders.last?.day == today.adding(days: ReminderPlanner.maxPending - 1))
    }

    @Test func settingsSurviveStorage() {
        let settings = ReminderSettings(isOn: false, hour: 18, minute: 5, leadDays: [7, 0])
        #expect(ReminderSettings(rawValue: settings.rawValue) == settings)
        #expect(ReminderSettings(rawValue: ReminderSettings(leadDays: []).rawValue)?.leadDays == [])
        for broken in ["", "on", "maybe;9:0;1", "on;25:00;1", "on;9;1"] {
            #expect(ReminderSettings(rawValue: broken) == nil)
        }
    }
}
