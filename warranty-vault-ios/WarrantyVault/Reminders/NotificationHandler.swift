import Foundation
import UserNotifications

/// Opens the item when its reminder is tapped, and shows reminders that arrive while the app is open.
final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
    private let store: VaultStore

    init(store: VaultStore) {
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
        let itemID = response.notification.request.content.userInfo[ReminderScheduler.itemIDKey] as? String
        Task { @MainActor in
            if let id = itemID.flatMap(UUID.init(uuidString:)) { store.itemToOpen = store.item(id: id) }
            completionHandler()
        }
    }
}
