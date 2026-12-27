import Foundation

enum FoodCategory: String, CaseIterable, Identifiable, Sendable {
    case dairy, eggs, meat, fish, vegetables, fruit, bread, leftovers, drinks, other

    var id: Self { self }

    var name: String {
        switch self {
        case .dairy: "Dairy"
        case .eggs: "Eggs"
        case .meat: "Meat"
        case .fish: "Fish"
        case .vegetables: "Vegetables"
        case .fruit: "Fruit"
        case .bread: "Bread"
        case .leftovers: "Leftovers"
        case .drinks: "Drinks"
        case .other: "Other"
        }
    }

    var emoji: String {
        switch self {
        case .dairy: "🥛"
        case .eggs: "🥚"
        case .meat: "🥩"
        case .fish: "🐟"
        case .vegetables: "🥬"
        case .fruit: "🍎"
        case .bread: "🍞"
        case .leftovers: "🍲"
        case .drinks: "🧃"
        case .other: "🍽️"
        }
    }
}

enum StorageLocation: String, CaseIterable, Identifiable, Sendable {
    case fridge, freezer, pantry

    var id: Self { self }

    var name: String {
        switch self {
        case .fridge: "Fridge"
        case .freezer: "Freezer"
        case .pantry: "Pantry"
        }
    }
}

/// What happened to a food once it left the list.
enum Outcome: String, Sendable {
    case eaten, tossed

    var name: String {
        switch self {
        case .eaten: "Eaten"
        case .tossed: "Tossed"
        }
    }
}
