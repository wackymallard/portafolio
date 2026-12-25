import UserNotifications

/// The optional daily "Got five minutes?" notification.
enum ReminderScheduler {
    private static let identifier = "daily-cleanup-reminder"

    /// Asks for permission the first time; afterwards returns the saved answer.
    static func requestPermission() async -> Bool {
        let center = UNUserNotificationCenter.current()
        do {
            return try await center.requestAuthorization(options: [.alert, .sound])
        } catch {
            return false
        }
    }

    static func scheduleDaily(hour: Int, minute: Int) async {
        let content = UNMutableNotificationContent()
        content.title = "Got five minutes?"
        content.body = "A quick photo cleanup session is waiting for you."
        content.sound = .default

        var time = DateComponents()
        time.hour = hour
        time.minute = minute
        let trigger = UNCalendarNotificationTrigger(dateMatching: time, repeats: true)
        let request = UNNotificationRequest(identifier: identifier, content: content, trigger: trigger)

        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [identifier])
        try? await center.add(request)
    }

    static func cancel() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [identifier])
    }
}
