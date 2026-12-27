#if DEBUG
import Foundation
import SwiftData

/// Sample foods for previews, UI tests and trying the app out (launch argument `--demo-data`).
enum DemoData {
    @MainActor
    static func insert(into context: ModelContext, now: Date = .now) {
        let today = CalendarDay(now)
        let foods: [(String, FoodCategory, StorageLocation, String, Int)] = [
            ("Smoked ham", .meat, .fridge, "", -1),
            ("Milk", .dairy, .fridge, "1 litre", 0),
            ("Salmon fillets", .fish, .fridge, "2", 1),
            ("Baby spinach", .vegetables, .fridge, "", 2),
            ("Sourdough", .bread, .pantry, "Half a loaf", 3),
            ("Greek yogurt", .dairy, .fridge, "4 pots", 5),
            ("Eggs", .eggs, .fridge, "10", 7),
            ("Orange juice", .drinks, .fridge, "", 12),
            ("Bolognese", .leftovers, .freezer, "3 portions", 64),
        ]
        for (name, category, location, quantity, days) in foods {
            let draft = FoodDraft(
                name: name, category: category, location: location,
                quantity: quantity, expiry: today.adding(days: days)
            )
            context.insert(FoodItem(draft, now: now))
        }

        let history: [(String, FoodCategory, Outcome, Int)] = [
            ("Chicken thighs", .meat, .eaten, 1), ("Strawberries", .fruit, .eaten, 2),
            ("Coriander", .vegetables, .tossed, 4), ("Lentil soup", .leftovers, .eaten, 6),
            ("Mozzarella", .dairy, .eaten, 9),
        ]
        for (name, category, outcome, daysAgo) in history {
            let day = today.adding(days: -daysAgo)
            let item = FoodItem(FoodDraft(name: name, category: category, expiry: day), now: now)
            item.resolve(as: outcome, on: day.date(hour: 19))
            context.insert(item)
        }
    }

    @MainActor
    static var container: ModelContainer {
        let container = try! ModelContainer(
            for: FoodItem.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true)
        )
        insert(into: container.mainContext)
        return container
    }
}
#endif
