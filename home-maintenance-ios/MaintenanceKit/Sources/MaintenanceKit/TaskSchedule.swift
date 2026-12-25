/// How often a task comes back.
public struct RepeatRule: Hashable, Sendable {
    public enum Unit: String, CaseIterable, Sendable {
        case day, week, month, year
    }

    /// What the next due date is counted from.
    public enum Basis: String, CaseIterable, Sendable {
        /// From the day it was done. Right for wear, such as air filters.
        case completion
        /// From the original date, however late it was done. Right for seasons,
        /// such as draining outdoor faucets every October.
        case calendar
    }

    public var every: Int
    public var unit: Unit
    public var basis: Basis

    public init(every: Int, _ unit: Unit, from basis: Basis = .completion) {
        self.every = max(every, 1)
        self.unit = unit
        self.basis = basis
    }

    /// "Every month", "Every 3 months".
    public var summary: String {
        every == 1 ? "Every \(unit.rawValue)" : "Every \(every) \(unit.rawValue)s"
    }
}

/// When a task is due, and how that changes when it's done or put off.
public struct TaskSchedule: Hashable, Sendable {
    /// Nil once a one-time task has been done.
    public private(set) var due: CalendarDay?
    /// The date that calendar-based repeats are counted from. Counting from here,
    /// not from the last due date, keeps a task on the 31st from drifting to the 28th.
    public private(set) var anchor: CalendarDay
    /// Nil for a one-time task.
    public private(set) var rule: RepeatRule?
    public private(set) var snoozedUntil: CalendarDay?

    public init(due: CalendarDay, rule: RepeatRule?) {
        self.init(due: due, anchor: due, rule: rule, snoozedUntil: nil)
    }

    /// Rebuilds a stored schedule.
    public init(due: CalendarDay?, anchor: CalendarDay, rule: RepeatRule?, snoozedUntil: CalendarDay?) {
        self.due = due
        self.anchor = anchor
        self.rule = rule
        self.snoozedUntil = snoozedUntil
    }

    public mutating func complete(on day: CalendarDay) {
        guard let due else { return }
        self.due = nextDue(after: day, due: due)
        snoozedUntil = nil
    }

    public mutating func snooze(until day: CalendarDay) {
        guard due != nil else { return }
        snoozedUntil = day
    }

    /// Applies an edit. A new date or repeat rule restarts the calendar pattern from the
    /// due date shown to the homeowner. Only a new date clears a snooze.
    public mutating func reschedule(due newDue: CalendarDay, rule newRule: RepeatRule?) {
        if newDue != due { snoozedUntil = nil }
        if newDue != due || newRule != rule { anchor = newDue }
        due = newDue
        rule = newRule
    }

    public func isSnoozed(on today: CalendarDay) -> Bool {
        guard let snoozedUntil else { return false }
        return snoozedUntil > today
    }

    /// Due today or earlier, and not put off to a later day.
    public func needsAttention(on day: CalendarDay) -> Bool {
        guard let due else { return false }
        return due <= day && !isSnoozed(on: day)
    }

    private func nextDue(after completed: CalendarDay, due: CalendarDay) -> CalendarDay? {
        guard let rule else { return nil }
        switch rule.basis {
        case .completion:
            return completed.adding(rule.every, rule.unit)
        case .calendar:
            // Skip dates already covered: done early uses up the current due date,
            // and done very late doesn't leave a backlog of missed ones.
            let covered = max(due, completed)
            var step = 1
            while true {
                let next = anchor.adding(step * rule.every, rule.unit)
                if next > covered { return next }
                step += 1
            }
        }
    }
}
