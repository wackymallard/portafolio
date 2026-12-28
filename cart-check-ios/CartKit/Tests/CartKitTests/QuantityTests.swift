import Testing

@testable import CartKit

@Suite struct QuantityTests {
    /// Each request on its own, as "name × quantity".
    @Test(arguments: [
        ("2 loaves of bread", "Bread × 2 loaves"),
        ("a loaf of bread", "Bread × 1 loaf"),
        ("half a gallon of milk", "Milk × ½ gallon"),
        ("1 1/2 lbs ground beef", "Ground beef × 1½ lb"),
        ("1½ lb salmon", "Salmon × 1½ lb"),
        ("ground beef 2 lbs", "Ground beef × 2 lb"),
        ("ground beef (2 lbs)", "Ground beef × 2 lb"),
        ("2lb chicken", "Chicken × 2 lb"),
        ("500g pasta", "Pasta × 500 g"),
        ("1,5 kg arroz", "Arroz × 1½ kg"),
        ("eggs x2", "Eggs × 2"),
        ("2x eggs", "Eggs × 2"),
        ("milk x 2", "Milk × 2"),
        ("milk (2)", "Milk × 2"),
        ("apples 5", "Apples × 5"),
        ("a couple of avocados", "Avocados × 2"),
        ("a few limes", "Limes × a few"),
        ("two dozen eggs", "Eggs × 2 dozen"),
        ("half dozen eggs", "Eggs × ½ dozen"),
        ("12 pack of coke", "Coke × 1 12-pack"),
        ("2 12-packs of coke", "Coke × 2 12-packs"),
        ("6pk beer", "Beer × 1 6-pack"),
        ("2 14oz cans of tomatoes", "Tomatoes × 2 14 oz cans"),
        ("5 lb bag of potatoes", "Potatoes × 1 5 lb bag"),
        ("a big bag of chips", "Chips × 1 big bag"),
        ("2-3 avocados", "Avocados × 3"),
        ("2 more avocados", "Avocados × 2"),
        ("3 large avocados", "Large avocados × 3"),
        ("box of tissues", "Tissues × 1 box"),
        ("a can opener", "Can opener"),
        ("6 rolls", "Rolls × 6"),
        ("diapers size 4", "Diapers size 4"),
        ("half and half", "Half and half"),
        ("2 half and half", "Half and half × 2"),
        ("7 up", "7 up"),
        ("2% milk", "2% milk"),
        ("la croix", "La croix"),
    ])
    func reading(text: String, expected: String) {
        let request = MessageReader.readList(text).first
        #expect([request?.name, request?.quantity?.text].compactMap(\.self).joined(separator: " × ") == expected)
        #expect(MessageReader.readList(text).count == 1)
    }

    @Test func typedQuantities() {
        #expect(Quantity(text: "2 lb") == Quantity(amount: 2, unit: "lb"))
        #expect(Quantity(text: "3") == Quantity(amount: 3))
        #expect(Quantity(text: "enough for six") == Quantity(unit: "enough for six"))
        #expect(Quantity(text: "  ") == nil)
    }

    /// What the editor shows can be saved again without changing.
    @Test(arguments: [
        Quantity(amount: 2, unit: "loaf"), Quantity(amount: 0.5, unit: "gallon"), Quantity(amount: 1.5), Quantity(unit: "a few"),
        Quantity(amount: 1, unit: "12-pack"), Quantity(amount: 2, unit: "14 oz can"), Quantity(amount: 2.25, unit: "kg"),
    ])
    func textIsReadBackTheSame(quantity: Quantity) {
        #expect(Quantity(text: quantity.text) == quantity)
    }

    @Test func combining() {
        let two = Quantity(amount: 2), three = Quantity(amount: 3), bag = Quantity(amount: 1, unit: "bag")
        #expect(Quantity.larger(two, three) == three)
        #expect(Quantity.larger(three, two) == three)
        #expect(Quantity.larger(nil, bag) == bag)
        #expect(Quantity.areComparable(two, three))
        #expect(Quantity.areComparable(nil, bag))
        #expect(!Quantity.areComparable(two, bag))
    }
}
