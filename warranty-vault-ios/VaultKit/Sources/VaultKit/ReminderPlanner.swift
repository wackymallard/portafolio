import Foundation

/// The parts of an item that decide when to remind about it.
public struct RemindableItem: Sendable {
    public let id: UUID
    public let name: String
    public let end: CalendarDay

    public init(id: UUID, name: String, end: CalendarDay) {
        self.id = id
        self.name = name
        self.end = end
    }
}

public struct ReminderSettings: Sendable {
    public var time: TimeOfDay
    /// How many days before the end to remind. 0 is the last day itself.
    public var leadDays: Set<Int>

    public init(time: TimeOfDay, leadDays: Set<Int>) {
        self.time = time
        self.leadDays = leadDays
    }
}

/// One notification to schedule.
public struct Reminder: Hashable, Identifiable, Sendable {
    public let itemID: UUID
    public let name: String
    public let day: CalendarDay
    public let time: TimeOfDay
    public let end: CalendarDay

    public var id: String { "\(itemID.uuidString)-\(day.key)" }
    /// Counted from the day the reminder arrives, not from the day it was planned.
    public var daysLeft: Int { day.days(until: end) }
}

/// Decides which notifications to hand to iOS.
///
/// iOS keeps at most 64 pending notifications per app and silently drops the rest,
/// so the planner chooses which ones matter most instead of leaving it to chance.
public enum ReminderPlanner {
    /// Stays under 64 to leave room for the test reminder in Settings.
    public static let limit = 60

    public static func plan(
        _ items: [RemindableItem],
        settings: ReminderSettings,
        today: CalendarDay,
        now: TimeOfDay,
        limit: Int = limit
    ) -> [Reminder] {
        // A reminder set for the current minute may already have been missed.
        let firstDay = settings.time > now ? today : today.adding(1, .day)

        var next: [Reminder] = []
        var later: [Reminder] = []
        for item in items {
            let days = settings.leadDays.map { item.end.adding(-$0, .day) }.filter { $0 >= firstDay }.sorted()
            for (index, day) in days.enumerated() {
                let reminder = Reminder(
                    itemID: item.id, name: item.name, day: day, time: settings.time, end: item.end)
                // Every item's next reminder comes before anyone's second one.
                if index == 0 { next.append(reminder) } else { later.append(reminder) }
            }
        }
        let ranked = next.sorted(by: isEarlier) + later.sorted(by: isEarlier)
        return ranked.prefix(limit).sorted(by: isEarlier)
    }

    /// The item ID breaks ties so the same input always gives the same plan.
    private static func isEarlier(_ lhs: Reminder, _ rhs: Reminder) -> Bool {
        lhs.day != rhs.day ? lhs.day < rhs.day : lhs.itemID.uuidString < rhs.itemID.uuidString
    }
}
