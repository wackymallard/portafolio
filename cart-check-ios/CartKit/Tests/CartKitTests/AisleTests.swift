import Testing

@testable import CartKit

@Suite struct AisleTests {
    @Test(arguments: [
        ("Tomatoes", Aisle.produce), ("Tomato sauce", .pantry), ("Apple juice", .drinks), ("Frozen peas", .frozen),
        ("Peanut butter", .pantry), ("Peanut butter cups", .snacks), ("Butter", .dairy), ("Dog food", .pets), ("Hot dog buns", .bakery),
        ("Chicken broth", .pantry), ("Chicken nuggets", .frozen), ("Canned corn", .pantry), ("Chocolate milk", .dairy),
        ("Baby wipes", .baby), ("Clorox wipes", .household), ("Body wash", .health), ("Potato chips", .snacks), ("Cookies", .snacks),
        ("Yogurt with fruit", .dairy), ("Eggs (large)", .dairy), ("Peppers", .produce), ("Black pepper", .pantry), ("Ice cream", .frozen),
        ("Jugo de naranja", .drinks), ("Papel de baño", .household), ("Pan de ajo", .bakery), ("Comida para perro", .pets),
        ("Té", .drinks), ("Limones", .produce), ("Za'atar", .other), ("", .other),
    ])
    func aisles(name: String, expected: Aisle) {
        #expect(Aisle(for: name) == expected)
    }

    @Test func singularAndPluralAreTheSameItem() {
        for (one, many) in [
            ("Egg", "eggs"), ("Cookie", "Cookies"), ("Berry", "berries"), ("Tomato", "tomatoes"), ("Peach", "peaches"),
            ("Loaf", "loaves"), ("Box", "boxes"), ("limón", "Limones"), ("Asparagus", "asparagus"),
        ] {
            #expect(GroceryRequest.key(for: one) == GroceryRequest.key(for: many))
        }
        #expect(GroceryRequest.key(for: "Milk") != GroceryRequest.key(for: "Oat milk"))
    }
}
