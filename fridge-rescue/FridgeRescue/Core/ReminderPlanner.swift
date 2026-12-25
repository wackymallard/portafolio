import Foundation

/// The parts of a food that decide its reminders.
struct ReminderCandidate: Hashable, Sendable {
    var name: String
    var expiry: CalendarDay
    /// When the food got its current expiry date. Reminders due before this never had a chance to fire.
    var trackedSince: Date
}

/// One notification, covering every food that is due a reminder that day.
struct PlannedReminder: Hashable, Identifiable, Sendable {
    static let idPrefix = "rescue-"

    let day: CalendarDay
    let hour: Int
    let minute: Int
    let title: String
    let body: String

    var id: String { Self.idPrefix + String(day.key) }
}

/// Works out which notifications to schedule. It has no side effects, so it can be tested on its own.
enum ReminderPlanner {
    /// iOS keeps at most 64 pending notifications per app and silently drops the rest.
    /// One digest per day stays under that however much food there is.
    static let maxPending = 60

    static func plan(
        _ foods: [ReminderCandidate],
        settings: ReminderSettings,
        now: Date,
        timeZone: TimeZone = .current
    ) -> [PlannedReminder] {
        var foodsByDay: [CalendarDay: [ReminderCandidate]] = [:]
        for food in foods {
            for day in reminderDays(for: food, settings: settings, timeZone: timeZone)
            where day.date(hour: settings.hour, minute: settings.minute, timeZone: timeZone) > now {
                foodsByDay[day, default: []].append(food)
            }
        }

        return foodsByDay.sorted { $0.key < $1.key }.prefix(maxPending).map { day, foods in
            let text = digest(of: foods, on: day)
            return PlannedReminder(
                day: day, hour: settings.hour, minute: settings.minute,
                title: text.title, body: text.body
            )
        }
    }

    /// Every day a food gets a reminder, including days already past.
    static func reminderDays(
        for food: ReminderCandidate,
        settings: ReminderSettings,
        timeZone: TimeZone = .current
    ) -> [CalendarDay] {
        guard settings.isOn, !settings.leadDays.isEmpty else { return [] }

        func isAfterTracking(_ day: CalendarDay) -> Bool {
            day.date(hour: settings.hour, minute: settings.minute, timeZone: timeZone) > food.trackedSince
        }

        let days = settings.leadDays.map { food.expiry.adding(days: -$0) }.filter(isAfterTracking).sorted()
        if !days.isEmpty { return days }

        // The food was added too late for every chosen day, for example two days before it expires
        // when reminders come three days before. Use the next reminder time instead of staying silent.
        let added = CalendarDay(food.trackedSince, timeZone: timeZone)
        let next = isAfterTracking(added) ? added : added.adding(days: 1)
        return next <= food.expiry ? [next] : []
    }

    private static func digest(of foods: [ReminderCandidate], on day: CalendarDay) -> (title: String, body: String) {
        if foods.count == 1, let food = foods.first {
            let phrase = Urgency.phrase(daysLeft: day.days(until: food.expiry))
            return ("\(food.name) \(phrase)", "Eat it, cook it or freeze it before it goes to waste.")
        }

        let groups = Dictionary(grouping: foods) { day.days(until: $0.expiry) }
        let sentences = groups.sorted { $0.key < $1.key }.map { daysLeft, foods in
            "\(groupName(daysLeft: daysLeft)): \(list(foods.map(\.name)))."
        }
        return ("\(foods.count) foods to rescue", sentences.joined(separator: " "))
    }

    private static func groupName(daysLeft: Int) -> String {
        switch daysLeft {
        case 0: "Today"
        case 1: "Tomorrow"
        default: "In \(daysLeft) days"
        }
    }

    private static func list(_ names: [String]) -> String {
        let shown = 4
        let sorted = names.sorted { $0.localizedCaseInsensitiveCompare($1) == .orderedAscending }
        let extra = sorted.count > shown ? " and \(sorted.count - shown) more" : ""
        return sorted.prefix(shown).joined(separator: ", ") + extra
    }
}
