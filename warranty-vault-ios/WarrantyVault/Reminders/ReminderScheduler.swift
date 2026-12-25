import Foundation
import UserNotifications
import VaultKit

/// Keeps the notifications pending in iOS in step with the vault.
@MainActor
final class ReminderScheduler {
    nonisolated static let itemIDKey = "itemID"
    private static let testID = "test"

    private let center = UNUserNotificationCenter.current()
    private var currentSync = 0

    func permission() async -> UNAuthorizationStatus {
        await center.notificationSettings().authorizationStatus
    }

    func requestPermission() async -> UNAuthorizationStatus {
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
        return await permission()
    }

    /// Brings pending reminders in line with a fresh plan. Safe to call often:
    /// a newer call makes an older one that is still running stop.
    func sync(_ items: [RemindableItem], settings: ReminderSettings) async {
        currentSync += 1
        let thisSync = currentSync

        let now = Date()
        let plan = ReminderPlanner.plan(items, settings: settings, today: CalendarDay(now), now: TimeOfDay(now))

        // Remove only what's no longer wanted, rather than everything, so there's
        // never a moment with no reminders scheduled.
        let wanted = Set(plan.map(\.id)).union([Self.testID])
        let pending = await center.pendingNotificationRequests().map(\.identifier)
        guard thisSync == currentSync else { return }
        center.removePendingNotificationRequests(withIdentifiers: pending.filter { !wanted.contains($0) })

        for reminder in plan {
            // Fails only when notifications are off, which the vault tells the owner about.
            try? await center.add(request(for: reminder))
            guard thisSync == currentSync else { return }
        }
        await clearDelivered(except: Set(items.map(\.id.uuidString)))
    }

    func sendTest() async {
        let content = UNMutableNotificationContent()
        content.title = "Reminders are working"
        content.body = "This is how you'll hear about warranties that are about to end."
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)
        try? await center.add(UNNotificationRequest(identifier: Self.testID, content: content, trigger: trigger))
    }

    private func request(for reminder: Reminder) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = reminder.name
        content.body = Self.body(for: reminder)
        content.sound = .default
        content.userInfo = [Self.itemIDKey: reminder.itemID.uuidString]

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

    private static func body(for reminder: Reminder) -> String {
        if reminder.daysLeft == 0 { return "Today is the last day of the warranty. Make any claim now." }
        let days = CoverageText.count(reminder.daysLeft, "day")
        return "The warranty ends in \(days), on \(reminder.end.longFormat). Check for problems while it's still covered."
    }

    /// Clears reminders in Notification Center for items that are gone or no longer need them.
    private func clearDelivered(except current: Set<String>) async {
        let stale = await center.deliveredNotifications().compactMap { notification -> String? in
            let request = notification.request
            guard let itemID = request.content.userInfo[Self.itemIDKey] as? String else { return nil }
            return current.contains(itemID) ? nil : request.identifier
        }
        center.removeDeliveredNotifications(withIdentifiers: stale)
    }
}
