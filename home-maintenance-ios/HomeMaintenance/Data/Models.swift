import Foundation
import MaintenanceKit
import SwiftData

// Days are stored as sortable integers (see `CalendarDay.key`), not as `Date`,
// so a due date stays on the same day when the phone changes time zone.

@Model
final class MaintenanceTask {
    var id: UUID = UUID()
    var title: String = ""
    var notes: String = ""
    var categoryName: String = TaskCategory.other.rawValue
    /// Set when the task came from the built-in list, so it isn't offered twice.
    var templateID: String?
    var leadDays: Int = 0

    private var dueDay: Int?
    private var anchorDay: Int = 0
    private var snoozedUntilDay: Int?
    /// 0 means a one-time task.
    private var repeatEvery: Int = 0
    private var repeatUnit: String = RepeatRule.Unit.month.rawValue
    private var repeatBasis: String = RepeatRule.Basis.completion.rawValue

    @Relationship(deleteRule: .cascade, inverse: \CompletionRecord.task)
    var completions: [CompletionRecord] = []

    init(
        title: String, notes: String, category: TaskCategory, schedule: TaskSchedule,
        leadDays: Int, templateID: String? = nil
    ) {
        self.title = title
        self.notes = notes
        self.categoryName = category.rawValue
        self.leadDays = leadDays
        self.templateID = templateID
        self.schedule = schedule
    }

    convenience init(template: TaskTemplate, due: CalendarDay) {
        self.init(
            title: template.title, notes: template.notes, category: template.category,
            schedule: TaskSchedule(due: due, rule: template.rule),
            leadDays: template.leadDays, templateID: template.id)
    }

    var category: TaskCategory {
        get { TaskCategory(rawValue: categoryName) ?? .other }
        set { categoryName = newValue.rawValue }
    }

    var schedule: TaskSchedule {
        get {
            var rule: RepeatRule?
            if repeatEvery > 0 {
                rule = RepeatRule(
                    every: repeatEvery,
                    RepeatRule.Unit(rawValue: repeatUnit) ?? .month,
                    from: RepeatRule.Basis(rawValue: repeatBasis) ?? .completion)
            }
            let due = dueDay.flatMap(CalendarDay.init(key:))
            return TaskSchedule(
                due: due,
                anchor: CalendarDay(key: anchorDay) ?? due ?? CalendarDay(Date()),
                rule: rule,
                snoozedUntil: snoozedUntilDay.flatMap(CalendarDay.init(key:)))
        }
        set {
            dueDay = newValue.due?.key
            anchorDay = newValue.anchor.key
            snoozedUntilDay = newValue.snoozedUntil?.key
            repeatEvery = newValue.rule?.every ?? 0
            if let rule = newValue.rule {
                repeatUnit = rule.unit.rawValue
                repeatBasis = rule.basis.rawValue
            }
        }
    }

    var due: CalendarDay? { schedule.due }

    /// The completion that set the current due date, which is the one that can be undone.
    /// It isn't always the latest by day: a job can be logged after the fact.
    var lastRecorded: CompletionRecord? {
        completions.max { $0.recordedAt < $1.recordedAt }
    }

    var remindable: RemindableTask {
        RemindableTask(id: id, title: title, schedule: schedule, leadDays: leadDays)
    }
}

@Model
final class CompletionRecord {
    var id: UUID = UUID()
    var note: String = ""
    var recordedAt: Date = Date()
    var task: MaintenanceTask?

    private var completedDay: Int = 0
    // The schedule before this completion, so it can be undone.
    private var previousDueDay: Int = 0
    private var previousAnchorDay: Int = 0
    private var previousSnoozedUntilDay: Int?

    init(completedOn day: CalendarDay, note: String, previous: TaskSchedule) {
        self.note = note
        self.completedDay = day.key
        self.previousDueDay = previous.due?.key ?? day.key
        self.previousAnchorDay = previous.anchor.key
        self.previousSnoozedUntilDay = previous.snoozedUntil?.key
    }

    var day: CalendarDay { CalendarDay(key: completedDay) ?? CalendarDay(recordedAt) }

    /// Puts the most recent day first.
    static func newestFirst(_ lhs: CompletionRecord, _ rhs: CompletionRecord) -> Bool {
        (lhs.completedDay, lhs.recordedAt) > (rhs.completedDay, rhs.recordedAt)
    }

    /// The due dates from before this completion, with the task's current repeat rule.
    func scheduleBefore(rule: RepeatRule?) -> TaskSchedule {
        let due = CalendarDay(key: previousDueDay) ?? day
        return TaskSchedule(
            due: due,
            anchor: CalendarDay(key: previousAnchorDay) ?? due,
            rule: rule,
            snoozedUntil: previousSnoozedUntilDay.flatMap(CalendarDay.init(key:)))
    }
}
