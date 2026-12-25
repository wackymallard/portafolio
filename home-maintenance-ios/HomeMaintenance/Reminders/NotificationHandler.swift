import Foundation
import UserNotifications

/// Handles taps on reminders and on their "Mark Done" and "Remind Me Tomorrow" buttons.
final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
    private enum Action {
        static let done = "done"
        static let tomorrow = "tomorrow"
    }

    static let reminderCategory = UNNotificationCategory(
        identifier: "reminder",
        actions: [
            UNNotificationAction(identifier: Action.done, title: "Mark Done"),
            UNNotificationAction(identifier: Action.tomorrow, title: "Remind Me Tomorrow"),
        ],
        intentIdentifiers: [])

    private let store: TaskStore

    init(store: TaskStore) {
        self.store = store
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let taskID = response.notification.request.content.userInfo[ReminderScheduler.taskIDKey] as? String
        let action = response.actionIdentifier
        Task { @MainActor in
            if let id = taskID.flatMap(UUID.init(uuidString:)) {
                await handle(action, taskID: id)
            }
            // iOS may suspend the app as soon as this is called, so it comes last.
            completionHandler()
        }
    }

    @MainActor
    private func handle(_ action: String, taskID: UUID) async {
        guard let task = store.task(id: taskID) else { return }
        // The app may have been asleep since yesterday.
        await store.refresh()
        switch action {
        case Action.done:
            store.complete(task)
        case Action.tomorrow:
            store.snooze(task, days: 1)
        case UNNotificationDefaultActionIdentifier:
            store.taskToOpen = task
        default:
            return
        }
        await store.syncReminders()
    }
}
