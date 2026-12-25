import Foundation
import MaintenanceKit
import SwiftData
import SwiftUI
import UserNotifications

/// Every change to a task goes through here, so saving and rescheduling
/// reminders can't be forgotten.
@MainActor
@Observable
final class TaskStore {
    struct UndoableCompletion: Equatable {
        let recordID: UUID
        let message: String
    }

    private(set) var today = CalendarDay(Date())
    private(set) var permission = UNAuthorizationStatus.notDetermined
    /// Set for a few seconds after a task is marked done.
    var undoable: UndoableCompletion?
    /// Set when a notification is tapped.
    var taskToOpen: MaintenanceTask?
    var saveError: String?

    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private let scheduler = ReminderScheduler()

    init(context: ModelContext) {
        self.context = context
    }

    // MARK: Changes

    func add(_ tasks: [MaintenanceTask]) {
        tasks.forEach(context.insert)
        save()
        Task { await requestPermissionIfNeeded() }
    }

    #if DEBUG
        /// Adds without asking for permission to notify.
        func insertSample(_ task: MaintenanceTask) {
            context.insert(task)
        }
    #endif

    func update(_ change: () -> Void) {
        change()
        save()
    }

    func complete(_ task: MaintenanceTask, on day: CalendarDay? = nil, note: String = "") {
        guard task.due != nil else { return }
        let record = CompletionRecord(completedOn: day ?? today, note: note, previous: task.schedule)
        context.insert(record)
        record.task = task
        task.schedule.complete(on: day ?? today)
        save()

        let next = task.due.map { "Next due \($0.formatted(relativeTo: today))" } ?? "All done"
        undoable = UndoableCompletion(recordID: record.id, message: "\(task.title)\n\(next)")
    }

    func snooze(_ task: MaintenanceTask, days: Int) {
        task.schedule.snooze(until: today.adding(days, .day))
        save()
    }

    /// Takes back a completion. Only the newest one moves the due date back;
    /// removing an older one just corrects the history.
    func remove(_ record: CompletionRecord) {
        if let task = record.task, task.lastRecorded?.id == record.id {
            task.schedule = record.scheduleBefore(rule: task.schedule.rule)
        }
        if undoable?.recordID == record.id { undoable = nil }
        context.delete(record)
        save()
    }

    func undoLastCompletion() {
        guard let id = undoable?.recordID else { return }
        undoable = nil
        let match = FetchDescriptor<CompletionRecord>(predicate: #Predicate { $0.id == id })
        if let record = try? context.fetch(match).first { remove(record) }
    }

    func delete(_ task: MaintenanceTask) {
        undoable = nil
        context.delete(task)
        save()
    }

    func task(id: UUID) -> MaintenanceTask? {
        try? context.fetch(FetchDescriptor<MaintenanceTask>(predicate: #Predicate { $0.id == id })).first
    }

    private func save() {
        do {
            try context.save()
        } catch {
            saveError = error.localizedDescription
        }
        Task { await syncReminders() }
    }

    // MARK: Reminders

    /// Call when the app becomes active and when the date changes.
    func refresh() async {
        let now = CalendarDay(Date())
        if today != now { today = now }
        permission = await scheduler.permission()
        await syncReminders()
    }

    func syncReminders() async {
        let tasks = (try? context.fetch(FetchDescriptor<MaintenanceTask>())) ?? []
        await scheduler.sync(tasks.map(\.remindable), settings: AppSettings.reminders)
    }

    /// Asks once, right after the homeowner first adds something to be reminded about.
    func requestPermissionIfNeeded() async {
        permission = await scheduler.permission()
        guard permission == .notDetermined else { return }
        permission = await scheduler.requestPermission()
        await syncReminders()
    }

    func sendTestReminder() async {
        await scheduler.sendTest()
    }
}
