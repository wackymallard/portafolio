/// One thing a message asks for.
public struct GroceryRequest: Equatable, Sendable {
    public var name: String
    public var quantity: Quantity?
    public var aisle: Aisle
    /// Only known when the pasted text says who wrote each line, as copied WhatsApp chats do.
    public var requester: String?
    /// False when it could be something other than groceries, like "the kids" in "can you get the kids?"
    public var isCertain: Bool

    public init(
        name: String, quantity: Quantity? = nil, aisle: Aisle? = nil, requester: String? = nil, isCertain: Bool = true
    ) {
        self.name = name
        self.quantity = quantity
        self.aisle = aisle ?? Aisle(for: name)
        self.requester = requester
        self.isCertain = isCertain
    }

    public var key: String { Self.key(for: name) }

    /// The same for "Eggs", "egg" and "EGGS", so one item isn't listed twice.
    public static func key(for name: String) -> String {
        Token.words(in: name).map { Groceries.stem($0.key) }.joined(separator: " ")
    }
}
