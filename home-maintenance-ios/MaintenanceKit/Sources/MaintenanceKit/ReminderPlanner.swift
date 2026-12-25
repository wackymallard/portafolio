import Foundation

/// The parts of a task that decide when to remind about it.
public struct RemindableTask: Sendable {
    public let id: UUID
    public let title: String
    public let schedule: TaskSchedule
    /// How many days before the due date to give a heads-up. 0 means none.
    public let leadDays: Int

    public init(id: UUID, title: String, schedule: TaskSchedule, leadDays: Int) {
        self.id = id
        self.title = title
        self.schedule = schedule
        self.leadDays = leadDays
    }

    /// Whether a reminder that has already arrived still applies: the task is due,
    /// or inside its heads-up period, and hasn't been snoozed.
    public func hasCurrentReminder(on day: CalendarDay) -> Bool {
        guard let due = schedule.due, !schedule.isSnoozed(on: day) else { return false }
        return day >= due.adding(-leadDays, .day)
    }
}

public struct ReminderSettings: Sendable {
    public var time: TimeOfDay
    /// Days between reminders once a task is overdue. Nil turns them off.
    public var overdueInterval: Int?

    public init(time: TimeOfDay, overdueInterval: Int?) {
        self.time = time
        self.overdueInterval = overdueInterval
    }
}

/// One notification to schedule.
public struct Reminder: Hashable, Identifiable, Sendable {
    public let taskID: UUID
    public let title: String
    public let day: CalendarDay
    public let time: TimeOfDay
    /// Counted from the day the reminder arrives, not from the day it was planned.
    public let daysUntilDue: Int
    /// The app icon number if nothing gets done before this reminder arrives.
    public let badge: Int

    public var id: String { "\(taskID.uuidString)-\(day.key)" }
    public var body: String { DueText.relative(daysUntilDue: daysUntilDue) }
}

/// Decides which notifications to hand to iOS.
///
/// iOS keeps at most 64 pending notifications per app and silently drops the rest,
/// so the planner chooses which ones matter most instead of leaving it to chance.
public enum ReminderPlanner {
    /// Stays under 64 to leave room for the test reminder in Settings.
    public static let limit = 60

    public static func plan(
        _ tasks: [RemindableTask],
        settings: ReminderSettings,
        today: CalendarDay,
        now: TimeOfDay,
        limit: Int = limit
    ) -> [Reminder] {
        // A reminder set for the current minute may already have been missed.
        let firstDay = settings.time > now ? today : today.adding(1, .day)

        var essential: [Reminder] = []
        var followUps: [Reminder] = []

        for task in tasks {
            guard let due = task.schedule.due else { continue }
            let days = reminderDays(for: task, due: due, settings: settings, from: firstDay, limit: limit)
            for (index, day) in days.enumerated() {
                let reminder = Reminder(
                    taskID: task.id,
                    title: task.title,
                    day: day,
                    time: settings.time,
                    daysUntilDue: day.days(until: due),
                    badge: tasks.count { $0.schedule.needsAttention(on: day) })
                // Every task's next reminder and due-day reminder come before
                // anyone's repeat nudges.
                if index == 0 || day == due {
                    essential.append(reminder)
                } else {
                    followUps.append(reminder)
                }
            }
        }

        let ranked = essential.sorted(by: isEarlier) + followUps.sorted(by: isEarlier)
        return ranked.prefix(limit).sorted(by: isEarlier)
    }

    private static func reminderDays(
        for task: RemindableTask,
        due: CalendarDay,
        settings: ReminderSettings,
        from firstDay: CalendarDay,
        limit: Int
    ) -> [CalendarDay] {
        var days: Set<CalendarDay> = [due]
        if task.leadDays > 0 {
            days.insert(due.adding(-task.leadDays, .day))
        }

        var earliest = firstDay
        // Nudges count from the due date, or from the snooze day if that's later,
        // so a snooze isn't followed by another reminder the very next morning.
        var nudgeStart = due
        if let snoozedUntil = task.schedule.snoozedUntil {
            days.insert(snoozedUntil)
            earliest = max(earliest, snoozedUntil)
            nudgeStart = max(nudgeStart, snoozedUntil)
        }
        if let interval = settings.overdueInterval, interval > 0 {
            // Jump to the nudges still ahead, however overdue the task is.
            let passed = max(nudgeStart.days(until: earliest), 0) / interval
            for step in 0...limit {
                days.insert(nudgeStart.adding((passed + step) * interval, .day))
            }
        }
        return days.filter { $0 >= earliest }.sorted()
    }

    /// The task ID breaks ties so the same input always gives the same plan.
    private static func isEarlier(_ lhs: Reminder, _ rhs: Reminder) -> Bool {
        lhs.day != rhs.day ? lhs.day < rhs.day : lhs.taskID.uuidString < rhs.taskID.uuidString
    }
}
