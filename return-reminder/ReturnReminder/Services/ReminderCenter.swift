import Foundation
import Observation
import ReturnReminderCore
import SwiftData
import UserNotifications

/// Keeps the scheduled notifications in step with the saved receipts, and handles taps on them.
@MainActor
@Observable
final class ReminderCenter: NSObject {
    private(set) var authorization: UNAuthorizationStatus = .notDetermined
    /// Set when a reminder is tapped, so the list can open that receipt.
    var receiptToOpen: UUID?

    @ObservationIgnored private let container: ModelContainer
    @ObservationIgnored private let settings: AppSettings
    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private var syncTask: Task<Void, Never>?

    private enum Action {
        static let returned = "returned"
        static let snooze = "snooze"
    }

    private enum Category {
        static let upcoming = "return-upcoming"
        static let lastDay = "return-last-day"
    }

    init(container: ModelContainer, settings: AppSettings) {
        self.container = container
        self.settings = settings
        super.init()
        center.delegate = self

        let returned = UNNotificationAction(identifier: Action.returned, title: "Mark as Returned")
        let snooze = UNNotificationAction(identifier: Action.snooze, title: "Remind Me Tomorrow")
        center.setNotificationCategories([
            UNNotificationCategory(identifier: Category.upcoming, actions: [returned, snooze], intentIdentifiers: []),
            // Tomorrow would be too late on the last day.
            UNNotificationCategory(identifier: Category.lastDay, actions: [returned], intentIdentifiers: [])
        ])
    }

    var isAllowed: Bool { [.authorized, .provisional, .ephemeral].contains(authorization) }

    func refreshAuthorization() async {
        authorization = await center.notificationSettings().authorizationStatus
    }

    /// Asks for permission the first time; afterwards iOS remembers the answer.
    func requestAuthorization() async {
        _ = try? await center.requestAuthorization(options: [.alert, .sound])
        await refreshAuthorization()
        sync()
    }

    /// Reschedules every reminder from the saved receipts. Runs one at a time, so the last call
    /// always works from the latest data.
    @discardableResult
    func sync() -> Task<Void, Never> {
        let previous = syncTask
        let task = Task {
            await previous?.value
            await performSync()
        }
        syncTask = task
        return task
    }

    /// Drops a snoozed reminder whose wording may be out of date after an edit.
    func cancelSnooze(for id: UUID) {
        center.removePendingNotificationRequests(withIdentifiers: [snoozeIdentifier(id)])
    }

    private func performSync() async {
        await refreshAuthorization()
        let active = activeReceipts()
        let plan = ReminderPlanner.plan(deadlines: active.mapValues(\.deadline), preferences: settings.reminders, now: .now)

        let wanted = Set(plan.map(\.identifier)).union(active.keys.map(snoozeIdentifier))
        let pending = await center.pendingNotificationRequests().map(\.identifier)
        center.removePendingNotificationRequests(withIdentifiers: pending.filter { !wanted.contains($0) })

        guard isAllowed else { return }
        for reminder in plan {
            guard let receipt = active[reminder.receiptID] else { continue }
            try? await center.add(request(for: receipt, on: reminder.day, identifier: reminder.identifier))
        }
    }

    private func activeReceipts() -> [UUID: Receipt] {
        let receipts = (try? container.mainContext.fetch(FetchDescriptor<Receipt>())) ?? []
        return Dictionary(receipts.filter { $0.status == .active }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    private func request(for receipt: Receipt, on day: CalendarDay, identifier: String) -> UNNotificationRequest {
        let daysLeft = day.days(until: receipt.deadline)
        let content = UNMutableNotificationContent()
        content.title = switch daysLeft {
        case ...0: "Last day to return: \(receipt.merchant)"
        case 1: "1 day left to return: \(receipt.merchant)"
        default: "\(daysLeft) days left to return: \(receipt.merchant)"
        }
        content.body = ["Return by \(receipt.deadline.shortText)", receipt.formattedTotal, receipt.note.isEmpty ? nil : receipt.note]
            .compactMap { $0 }
            .joined(separator: " · ")
        content.sound = .default
        content.categoryIdentifier = daysLeft > 0 ? Category.upcoming : Category.lastDay
        content.threadIdentifier = receipt.id.uuidString
        content.userInfo = ["receiptID": receipt.id.uuidString]

        // Matching on wall-clock parts keeps a 9:00 reminder at 9:00 after a time zone change.
        var parts = DateComponents(year: day.year, month: day.month, day: day.day)
        parts.calendar = Calendar(identifier: .gregorian)
        parts.hour = settings.reminders.hour
        parts.minute = settings.reminders.minute
        return UNNotificationRequest(identifier: identifier, content: content,
                                     trigger: UNCalendarNotificationTrigger(dateMatching: parts, repeats: false))
    }

    private func snoozeIdentifier(_ id: UUID) -> String { "snooze-\(id.uuidString)" }

    private func handle(action: String, receiptID: UUID) async {
        guard let receipt = activeReceipts()[receiptID] else {
            if action == UNNotificationDefaultActionIdentifier { receiptToOpen = receiptID }
            return
        }
        switch action {
        case Action.returned:
            receipt.status = .returned
            try? container.mainContext.save()
            await sync().value
        case Action.snooze:
            let tomorrow = CalendarDay(.now).adding(days: 1)
            let alreadyPlanned = settings.daysBefore.contains(tomorrow.days(until: receipt.deadline))
            if tomorrow <= receipt.deadline, !alreadyPlanned {
                try? await center.add(request(for: receipt, on: tomorrow, identifier: snoozeIdentifier(receiptID)))
            }
        case UNNotificationDefaultActionIdentifier:
            receiptToOpen = receiptID
        default:
            break
        }
    }
}

extension ReminderCenter: UNUserNotificationCenterDelegate {
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .list, .sound])
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let action = response.actionIdentifier
        let id = (response.notification.request.content.userInfo["receiptID"] as? String).flatMap(UUID.init)
        Task { @MainActor in
            if let id { await handle(action: action, receiptID: id) }
            completionHandler()
        }
    }
}
