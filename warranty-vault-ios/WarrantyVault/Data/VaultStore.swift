import Foundation
import SwiftData
import SwiftUI
import UserNotifications
import VaultKit

/// Every change to an item goes through here, so saving and rescheduling
/// reminders can't be forgotten.
@MainActor
@Observable
final class VaultStore {
    private(set) var today = CalendarDay(Date())
    private(set) var permission = UNAuthorizationStatus.notDetermined
    /// Set when a notification is tapped.
    var itemToOpen: WarrantyItem?
    var saveError: String?

    @ObservationIgnored private let context: ModelContext
    @ObservationIgnored private let scheduler = ReminderScheduler()

    init(context: ModelContext) {
        self.context = context
    }

    // MARK: Changes

    /// Saves the form as a new item, or over `item` if there is one.
    func save(_ draft: ItemDraft, to item: WarrantyItem?) {
        insert(draft, over: item)
        save()
        if item == nil { Task { await requestPermissionIfNeeded() } }
    }

    func delete(_ item: WarrantyItem) {
        context.delete(item)
        save()
    }

    func setReminders(_ isOn: Bool, for item: WarrantyItem) {
        item.remindersOn = isOn
        save()
    }

    func item(id: UUID) -> WarrantyItem? {
        try? context.fetch(FetchDescriptor<WarrantyItem>(predicate: #Predicate { $0.id == id })).first
    }

    #if DEBUG
        /// Adds without asking for permission to notify.
        func insertSample(_ draft: ItemDraft) {
            insert(draft, over: nil)
            save()
        }
    #endif

    private func insert(_ draft: ItemDraft, over existing: WarrantyItem?) {
        let item: WarrantyItem
        if let existing {
            item = existing
            item.apply(draft.details, today: today)
        } else {
            item = WarrantyItem(draft.details, today: today)
            context.insert(item)
        }
        item.receiptText = draft.receiptText

        // Pages the form left alone are kept, not rewritten.
        let kept = Set(draft.pages.compactMap(\.saved?.persistentModelID))
        for page in item.pages where !kept.contains(page.persistentModelID) { context.delete(page) }
        for (position, page) in draft.pages.enumerated() {
            if let saved = page.saved {
                saved.position = position
            } else {
                let new = ReceiptPage(image: page.image, position: position)
                context.insert(new)
                new.item = item
            }
        }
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
        let items = (try? context.fetch(FetchDescriptor<WarrantyItem>())) ?? []
        await scheduler.sync(items.compactMap(\.remindable), settings: AppSettings.reminders)
    }

    /// Asks once, right after the owner first saves something to be reminded about.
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

/// The form's working copy. Nothing reaches the vault until it's saved.
struct ItemDraft {
    struct Page: Identifiable {
        let id = UUID()
        let image: Data
        /// Set when the page is already in the vault.
        var saved: ReceiptPage?
    }

    var details = ItemDetails()
    var pages: [Page] = []
    var receiptText = ""

    init() {}

    init(images: [Data]) {
        pages = images.map { Page(image: $0) }
    }

    init(_ item: WarrantyItem) {
        details = item.details
        pages = item.pages.map { Page(image: $0.image, saved: $0) }
        receiptText = item.receiptText
    }

    /// A new item that shares a receipt with one already in the vault.
    init(sameReceiptAs item: WarrantyItem) {
        details.store = item.store
        details.purchaseDay = item.purchaseDay
        details.currency = item.currency
        // The other item's warranty may have been corrected by hand, so go by the receipt.
        details.term = ReceiptParser.current(today: CalendarDay(Date())).read(text: item.receiptText).term
        pages = item.pages.map { Page(image: $0.image) }
        receiptText = item.receiptText
    }
}
