import Foundation
import Observation
import OSLog
import UserNotifications

/// Keeps the notifications iOS has scheduled in step with the user's food.
@MainActor
@Observable
final class ReminderCenter {
    enum Permission {
        case unknown, notAsked, granted, denied
    }

    private(set) var permission = Permission.unknown
    /// The soonest reminder iOS actually holds, read back after each sync.
    private(set) var next: PlannedReminder?

    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private let foregroundPresenter = ForegroundPresenter()
    @ObservationIgnored private var lastSync: Task<Void, Never>?
    @ObservationIgnored private let logger = Logger(subsystem: "FridgeRescue", category: "Reminders")

    init() {
        center.delegate = foregroundPresenter
    }

    func refreshPermission() async {
        permission = switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: .notAsked
        case .denied: .denied
        default: .granted
        }
    }

    /// Shows the system permission prompt if the user has not answered it yet.
    func requestPermissionIfNeeded() async {
        await refreshPermission()
        guard permission == .notAsked else { return }
        do {
            _ = try await center.requestAuthorization(options: [.alert, .sound])
        } catch {
            logger.error("Permission request failed: \(error)")
        }
        await refreshPermission()
    }

    /// Replaces the scheduled reminders with `plan`. Calls run one after another, so the latest plan wins.
    func sync(_ plan: [PlannedReminder]) {
        let previous = lastSync
        lastSync = Task {
            await previous?.value
            await replaceScheduled(with: plan)
        }
    }

    func sendTest() async throws {
        let content = UNMutableNotificationContent()
        content.title = "Reminders are working"
        content.body = "This is how Fridge Rescue will tell you about food to use up."
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 5, repeats: false)
        try await center.add(UNNotificationRequest(identifier: "test", content: content, trigger: trigger))
    }

    private func replaceScheduled(with plan: [PlannedReminder]) async {
        let wanted = Set(plan.map(\.id))
        let stale = await scheduledIDs().subtracting(wanted)
        center.removePendingNotificationRequests(withIdentifiers: Array(stale))

        // Without permission iOS would drop these. RootView syncs again once it is granted.
        if permission == .granted {
            for reminder in plan {
                do {
                    try await center.add(reminder.request)
                } catch {
                    logger.error("Could not schedule \(reminder.id): \(error)")
                }
            }
        }

        let scheduled = await scheduledIDs()
        next = plan.first { scheduled.contains($0.id) }
    }

    private func scheduledIDs() async -> Set<String> {
        let requests = await center.pendingNotificationRequests()
        return Set(requests.map(\.identifier).filter { $0.hasPrefix(PlannedReminder.idPrefix) })
    }
}

private extension PlannedReminder {
    var request: UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default

        // With no time zone set, this fires at the chosen time wherever the phone is.
        var when = DateComponents(year: day.year, month: day.month, day: day.day, hour: hour, minute: minute)
        when.calendar = Calendar(identifier: .gregorian)
        let trigger = UNCalendarNotificationTrigger(dateMatching: when, repeats: false)
        return UNNotificationRequest(identifier: id, content: content, trigger: trigger)
    }
}

/// Lets reminders appear while the app is open. iOS hides them by default.
private final class ForegroundPresenter: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }
}
