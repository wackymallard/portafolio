import Foundation
import SwiftData
import VaultKit

// Days are stored as sortable integers (see `CalendarDay.key`), not as `Date`,
// so an end date stays on the same day when the phone changes time zone.

@Model
final class WarrantyItem {
    var id: UUID = UUID()
    var name: String = ""
    var store: String = ""
    var serialNumber: String = ""
    var notes: String = ""
    var price: Decimal?
    var currency: String?
    var remindersOn: Bool = true
    /// The text read from the receipt, kept so the item can be found by anything printed on it.
    var receiptText: String = ""

    private var categoryName: String?
    private var purchaseDayKey: Int = 0
    // A term is a length (value and unit), an end day, or neither for a lifetime warranty.
    private var termValue: Int?
    private var termUnit: String?
    private var termEndDayKey: Int?

    @Relationship(deleteRule: .cascade, inverse: \ReceiptPage.item)
    private var unorderedPages: [ReceiptPage] = []

    init(_ details: ItemDetails, today: CalendarDay) {
        apply(details, today: today)
    }

    var purchaseDay: CalendarDay { CalendarDay(key: purchaseDayKey) ?? CalendarDay(Date()) }

    var term: WarrantyTerm {
        if let termValue, let unit = termUnit.flatMap(TimeUnit.init(rawValue:)) { return .length(termValue, unit) }
        if let day = termEndDayKey.flatMap(CalendarDay.init(key:)) { return .until(day) }
        return .lifetime
    }

    var coverage: Coverage { Coverage(purchased: purchaseDay, term: term) }

    var category: ItemCategory { categoryName.flatMap(ItemCategory.init(rawValue:)) ?? .other }

    var pages: [ReceiptPage] { unorderedPages.sorted { $0.position < $1.position } }

    /// Everything editable in one value, for the form.
    var details: ItemDetails {
        var details = ItemDetails()
        details.name = name
        details.category = category
        details.store = store
        details.purchaseDay = purchaseDay
        details.term = term
        details.price = price
        details.currency = currency
        details.serialNumber = serialNumber
        details.notes = notes
        return details
    }

    func apply(_ details: ItemDetails, today: CalendarDay) {
        name = details.name
        categoryName = details.category?.rawValue
        store = details.store
        purchaseDayKey = (details.purchaseDay ?? today).key
        price = details.price
        currency = details.currency
        serialNumber = details.serialNumber
        notes = details.notes
        (termValue, termUnit, termEndDayKey) =
            switch details.term ?? .standard {
            case .length(let value, let unit): (value, unit.rawValue, nil)
            case .until(let day): (nil, nil, day.key)
            case .lifetime: (nil, nil, nil)
            }
    }

    /// Nil when there's nothing to remind about.
    var remindable: RemindableItem? {
        guard remindersOn, let end = coverage.end else { return nil }
        return RemindableItem(id: id, name: name, end: end)
    }

    func matches(_ search: String) -> Bool {
        [name, store, serialNumber, notes, category.title, receiptText]
            .contains { $0.localizedStandardContains(search) }
    }
}

@Model
final class ReceiptPage {
    /// Kept outside the database file because photos are large.
    @Attribute(.externalStorage) var image: Data = Data()
    var position: Int = 0
    var item: WarrantyItem?

    init(image: Data, position: Int) {
        self.image = image
        self.position = position
    }
}

extension WarrantyTerm {
    /// The most common length, used until the owner or a receipt says otherwise.
    static let standard = WarrantyTerm.length(1, .year)
}
