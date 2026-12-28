/// Where something is in the store, in the order most stores are walked.
public enum Aisle: String, CaseIterable, Codable, Sendable {
    case produce, bakery, meat, dairy, pantry, snacks, drinks, household, health, baby, pets, frozen, other

    public var title: String {
        switch self {
        case .produce: "Produce"
        case .bakery: "Bakery"
        case .meat: "Meat & Seafood"
        case .dairy: "Dairy & Eggs"
        case .pantry: "Pantry"
        case .snacks: "Snacks & Sweets"
        case .drinks: "Drinks"
        case .household: "Household"
        case .health: "Health & Beauty"
        case .baby: "Baby"
        case .pets: "Pets"
        case .frozen: "Frozen"
        case .other: "Other"
        }
    }

    /// The aisle for a name such as "Greek yogurt", or `.other` when it isn't recognized.
    public init(for name: String) {
        self = Groceries.match(Token.words(in: name))?.aisle ?? .other
    }
}
