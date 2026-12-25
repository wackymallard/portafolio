import Foundation

/// Everything the owner can fill in about an item, whether by hand or from a receipt.
public struct ItemDetails: Equatable, Sendable {
    public var name = ""
    public var category: ItemCategory?
    public var store = ""
    /// Nil until the owner picks a day or a receipt supplies one.
    public var purchaseDay: CalendarDay?
    public var term: WarrantyTerm?
    public var price: Decimal?
    public var currency: String?
    public var serialNumber = ""
    public var notes = ""

    public init() {}

    /// Copies what the receipt says into fields that are still empty.
    /// Anything the owner already typed stays as it is.
    public mutating func fillBlanks(from reading: ReceiptReading) {
        let item = reading.items.first
        if name.isEmpty, let item {
            name = item.name
            if price == nil {
                price = item.price
                currency = reading.currency
            }
        }
        if price == nil, let total = reading.total {
            price = total
            currency = reading.currency
        }
        if store.isEmpty { store = reading.store ?? "" }
        if serialNumber.isEmpty { serialNumber = reading.serialNumber ?? "" }
        purchaseDay = purchaseDay ?? reading.purchaseDay
        term = term ?? reading.term
        category = category ?? ItemCategory.guess(from: name)
    }
}
