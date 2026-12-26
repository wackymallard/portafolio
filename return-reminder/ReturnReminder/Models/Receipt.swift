import Foundation
import ReturnReminderCore
import SwiftData

enum ReceiptStatus: String {
    /// Still deciding; reminders are on.
    case active
    case returned
    case kept
}

@Model
final class Receipt {
    @Attribute(.unique) var id: UUID
    var merchant: String
    var note: String
    var total: Decimal?
    var currencyCode: String
    var windowDays: Int?
    var createdAt: Date
    @Relationship(deleteRule: .cascade, inverse: \ReceiptPage.receipt) var pages: [ReceiptPage]

    // Days are stored as yyyymmdd numbers so they sort and never shift with the time zone.
    private(set) var purchaseKey: Int
    private(set) var deadlineKey: Int
    private var sourceRaw: String
    private var statusRaw: String

    init(draft: ReceiptDraft, pages: [Data] = []) {
        id = UUID()
        merchant = draft.merchant
        note = draft.note
        total = draft.total
        currencyCode = draft.currencyCode ?? Self.localCurrency
        windowDays = draft.windowDays
        createdAt = .now
        self.pages = pages.enumerated().map { ReceiptPage(index: $0.offset, imageData: $0.element) }
        purchaseKey = draft.purchaseDay.key
        deadlineKey = draft.deadline.key
        sourceRaw = draft.source.rawValue
        statusRaw = ReceiptStatus.active.rawValue
    }

    var purchaseDay: CalendarDay { CalendarDay(key: purchaseKey) ?? CalendarDay(createdAt) }
    var deadline: CalendarDay { CalendarDay(key: deadlineKey) ?? purchaseDay }
    var source: DeadlineSource { DeadlineSource(rawValue: sourceRaw) ?? .custom }

    var status: ReceiptStatus {
        get { ReceiptStatus(rawValue: statusRaw) ?? .active }
        set { statusRaw = newValue.rawValue }
    }

    var sortedPages: [ReceiptPage] { pages.sorted { $0.index < $1.index } }

    var formattedTotal: String? { total?.formatted(.currency(code: currencyCode)) }

    func apply(_ draft: ReceiptDraft) {
        merchant = draft.merchant
        note = draft.note
        total = draft.total
        currencyCode = draft.currencyCode ?? currencyCode
        windowDays = draft.windowDays
        purchaseKey = draft.purchaseDay.key
        deadlineKey = draft.deadline.key
        sourceRaw = draft.source.rawValue
    }

    func draft(standardWindow: Int) -> ReceiptDraft {
        ReceiptDraft(merchant: merchant, purchaseDay: purchaseDay, deadline: deadline, source: source,
                     windowDays: windowDays, total: total, currencyCode: currencyCode, note: note,
                     standardWindow: standardWindow)
    }

    static var localCurrency: String { Locale.current.currency?.identifier ?? "USD" }
}

/// A scanned page. Kept apart from `Receipt` so listing receipts doesn't load images.
@Model
final class ReceiptPage {
    var index: Int
    @Attribute(.externalStorage) var imageData: Data
    var receipt: Receipt?

    init(index: Int, imageData: Data) {
        self.index = index
        self.imageData = imageData
    }
}
