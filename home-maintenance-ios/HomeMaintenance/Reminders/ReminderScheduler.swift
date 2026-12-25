import Foundation
import MaintenanceKit
import UserNotifications

/// Keeps the notifications pending in iOS in step with the tasks.
@MainActor
final class ReminderScheduler {
    static let taskIDKey = "taskID"
    private static let testID = "test"

    private let center = UNUserNotificationCenter.current()
    private var currentSync = 0

    func permission() async -> UNAuthorizationStatus {
        await center.notificationSettings().authorizationStatus
    }

    func requestPermission() async -> UNAuthorizationStatus {
        _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
        return await permission()
    }

    /// Brings pending reminders in line with a fresh plan. Safe to call often:
    /// a newer call makes an older one that is still running stop.
    func sync(_ tasks: [RemindableTask], settings: ReminderSettings) async {
        currentSync += 1
        let thisSync = currentSync

        let now = Date()
        let today = CalendarDay(now)
        let plan = ReminderPlanner.plan(tasks, settings: settings, today: today, now: TimeOfDay(now))

        // Remove only what's no longer wanted, rather than everything, so there's
        // never a moment with no reminders scheduled.
        let wanted = Set(plan.map(\.id)).union([Self.testID])
        let pending = await center.pendingNotificationRequests().map(\.identifier)
        guard thisSync == currentSync else { return }
        center.removePendingNotificationRequests(withIdentifiers: pending.filter { !wanted.contains($0) })

        for reminder in plan {
            // Fails only when notifications are off, which Upcoming tells the homeowner about.
            try? await center.add(request(for: reminder))
            guard thisSync == currentSync else { return }
        }

        try? await center.setBadgeCount(tasks.count { $0.schedule.needsAttention(on: today) })
        let current = tasks.filter { $0.hasCurrentReminder(on: today) }.map(\.id.uuidString)
        await clearDelivered(except: Set(current))
    }

    func sendTest() async {
        let content = UNMutableNotificationContent()
        content.title = "Reminders are working"
        content.body = "This is how you'll hear about tasks that are due."
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)
        try? await center.add(UNNotificationRequest(identifier: Self.testID, content: content, trigger: trigger))
    }

    private func request(for reminder: Reminder) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = reminder.title
        content.body = reminder.body
        content.sound = .default
        content.badge = reminder.badge as NSNumber
        content.categoryIdentifier = NotificationHandler.reminderCategory.identifier
        content.userInfo = [Self.taskIDKey: reminder.taskID.uuidString]

        // No time zone is set, so 9:00 means 9:00 wherever the phone is.
        var when = DateComponents()
        when.calendar = Calendar(identifier: .gregorian)
        when.year = reminder.day.year
        when.month = reminder.day.month
        when.day = reminder.day.day
        when.hour = reminder.time.hour
        when.minute = reminder.time.minute
        let trigger = UNCalendarNotificationTrigger(dateMatching: when, repeats: false)
        return UNNotificationRequest(identifier: reminder.id, content: content, trigger: trigger)
    }

    /// Clears reminders in Notification Center for tasks that no longer need doing.
    private func clearDelivered(except current: Set<String>) async {
        let stale = await center.deliveredNotifications().compactMap { notification -> String? in
            let request = notification.request
            guard let taskID = request.content.userInfo[Self.taskIDKey] as? String else { return nil }
            return current.contains(taskID) ? nil : request.identifier
        }
        center.removeDeliveredNotifications(withIdentifiers: stale)
    }
}
