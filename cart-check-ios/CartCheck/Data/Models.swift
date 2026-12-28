import CartKit
import Foundation
import SwiftData

@Model
final class GroceryItem {
    var id: UUID = UUID()
    var name: String = ""
    /// Everyone who asked for it.
    var requesters: [String] = []
    var addedAt: Date = Date()
    /// When it was ticked off, or nil while it still has to be found.
    var cartedAt: Date?

    private var amount: Double?
    private var unit: String?
    private var aisleName: String = Aisle.other.rawValue

    init(_ values: Values) {
        apply(values)
    }

    var isInCart: Bool { cartedAt != nil }
    var key: String { GroceryRequest.key(for: name) }

    var quantity: Quantity? {
        get { amount == nil && unit == nil ? nil : Quantity(amount: amount, unit: unit) }
        set { (amount, unit) = (newValue?.amount, newValue?.unit) }
    }

    var aisle: Aisle {
        get { Aisle(rawValue: aisleName) ?? .other }
        set { aisleName = newValue.rawValue }
    }

    /// A copy that outlives the item, so a change can be undone.
    struct Values {
        var id = UUID()
        var name: String
        var quantity: Quantity?
        var aisle: Aisle
        var requesters: [String] = []
        var addedAt = Date()
        var cartedAt: Date?
    }

    var values: Values {
        Values(
            id: id, name: name, quantity: quantity, aisle: aisle, requesters: requesters, addedAt: addedAt, cartedAt: cartedAt)
    }

    func apply(_ values: Values) {
        id = values.id
        name = values.name
        quantity = values.quantity
        aisle = values.aisle
        requesters = values.requesters
        addedAt = values.addedAt
        cartedAt = values.cartedAt
    }
}

/// A message that arrived through Shortcuts and may ask for something the app doesn't recognize.
/// It waits here for a person to decide, so a request is never dropped without anyone knowing.
@Model
final class MessageToCheck {
    var text: String = ""
    var sender: String?
    var receivedAt: Date = Date()

    init(text: String, sender: String?) {
        self.text = text
        self.sender = sender
    }
}
