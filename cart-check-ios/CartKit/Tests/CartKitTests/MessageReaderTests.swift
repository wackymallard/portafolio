import Testing

@testable import CartKit

/// The items as one line, such as "Milk | Bread × 2 loaves | Kids?", where "?" marks an uncertain one.
private func read(_ message: String) -> String { describe(MessageReader.read(message)) }

private func describe(_ requests: [GroceryRequest]) -> String {
    requests.map { request in
        request.name + (request.quantity.map { " × \($0.text)" } ?? "") + (request.isCertain ? "" : "?")
    }
    .joined(separator: " | ")
}

@Suite struct EnglishMessageTests {
    @Test(arguments: [
        (
            "Hey can you grab milk, eggs and 2 loaves of bread on your way home? Thanks!",
            "Milk | Eggs | Bread × 2 loaves"
        ),
        ("we're out of toilet paper and need more dish soap", "Toilet paper | Dish soap"),
        (
            "Can you pick up a dozen eggs, 1 lb ground beef, mac and cheese, and half and half?",
            "Eggs × 1 dozen | Ground beef × 1 lb | Mac and cheese | Half and half"
        ),
        ("Get some chicken breast, rice, & broccoli for dinner tonight", "Chicken breast | Rice | Broccoli"),
        ("Don't forget the coffee!!", "Coffee"),
        ("Milk please", "Milk"),
        ("Eggs?", "Eggs"),
        ("I need paper towels for the party and some chips", "Paper towels | Chips"),
        ("could you pls stop by the store and get bananas", "Bananas"),
        ("grab milk after work and eggs", "Milk | Eggs"),
        ("Need: milk, bread, butter", "Milk | Bread | Butter"),
        ("We need milk. Also bread. And maybe some ice cream", "Milk | Bread | Ice cream"),
        ("Pick some milk up on your way back", "Milk"),
        ("Add tortillas to the list", "Tortillas"),
        ("Can you get the kids some snacks", "Snacks"),
        ("If you go to the store, get milk", "Milk"),
        ("If they have strawberries get 2, otherwise blueberries", "Strawberries × 2 | Blueberries"),
        ("some eggs would be great", "Eggs"),
        ("I'm making tacos so get tortillas, ground beef and cheese", "Tortillas | Ground beef | Cheese"),
        ("get chicken or turkey", "Chicken or turkey"),
        ("CAN YOU GET MILK AND GREEK YOGURT", "Milk | Greek yogurt"),
        ("get Dr. Pepper and 7 up", "Dr Pepper | 7 up"),
        ("get everything bagels and cream cheese", "Everything bagels | Cream cheese"),
        ("Get baking soda, cooking spray and vitamin C", "Baking soda | Cooking spray | Vitamin C"),
        ("2% milk, m&ms, and salt & pepper", "2% milk | M&ms | Salt | Pepper"),
    ])
    func requests(message: String, expected: String) {
        #expect(read(message) == expected)
    }

    /// Written the way people actually text.
    @Test(arguments: [
        (
            "Hey babe, when you're at Target can you get diapers (size 4), wipes and some more of that oat milk?",
            "Diapers (size 4) | Wipes | Oat milk"
        ),
        ("mom wants tomatoes, 2 cucumbers and feta for the salad", "Tomatoes | Cucumbers × 2 | Feta"),
        ("Sarah wants grapes and string cheese", "Grapes | String cheese"),
        (
            "We're having tacos tonight. Need shells, sour cream, lettuce, shredded cheese, and tomatoes if they have good ones",
            "Shells | Sour cream | Lettuce | Shredded cheese | Tomatoes"
        ),
        ("Could u grab me a coffee", "Coffee"),
        ("Also can you get those chips I like", "Chips"),
        ("can you get TP, OJ, and PB", "TP | OJ | PB"),
        (
            "hi hon! can u get: romaine, cherry tomatoes, cukes, 2 avos, and a thing of hummus",
            "Romaine | Cherry tomatoes | Cukes | Avos × 2 | Hummus"
        ),
        ("Sorry one more thing, trash bags", "Trash bags"),
        ("pls get stuff for sandwiches: ham, swiss, lettuce, mustard", "Ham | Swiss | Lettuce | Mustard"),
        ("Out of eggs again 😩", "Eggs"),
        (
            "Need stuff for dinner: chicken thighs, a bag of rice and 2 limes. Also we're almost out of olive oil.",
            "Chicken thighs | Rice × 1 bag | Limes × 2 | Olive oil"
        ),
        ("Can you grab the usual plus dog food?", "Dog food"),
        ("Get a cake for Ana's birthday", "Cake"),
        ("For breakfast tomorrow we need bagels, cream cheese & OJ", "Bagels | Cream cheese | OJ"),
        (
            "Buy: 1 doz eggs, 2 gal milk, 3 lbs. chicken, 1 pkg. bacon",
            "Eggs × 1 dozen | Milk × 2 gallons | Chicken × 3 lb | Bacon × 1 pack"
        ),
        ("Get AA batteries, Advil & a birthday card", "AA batteries | Advil | Birthday card"),
        ("Don't need eggs or milk, just bread", "Bread"),
        ("milk eggs bread", "Milk | Eggs | Bread"),
        ("get milk eggs whole wheat bread and bananas", "Milk | Eggs | Whole wheat bread | Bananas"),
        ("paper towels toilet paper", "Paper towels | Toilet paper"),
        ("Chicken noodle soup, bread crumbs and Doritos chips", "Chicken noodle soup | Bread crumbs | Doritos chips"),
    ])
    func realTexts(message: String, expected: String) {
        #expect(read(message) == expected)
    }

    @Test(arguments: [
        "Hey! On my way home. Love you",
        "The chicken was great last night",
        "Can you get the kids at 5?",
        "We need to talk",
        "Do you need anything from the store?",
        "Running to the store, need anything?",
        "i ate the last of the cereal lol",
        "Picking up food on the way, want anything?",
        "ok thanks!",
        "Happy birthday 🎂🎉",
        "Get home safe ❤️",
        "I'll grab milk after work",
        "Did you get the eggs?",
        "Running late, be there at 5:30",
        "Can you call me back?",
        "👍",
        "Liked “Can you get milk and eggs?”",
        "https://example.com/milk-and-eggs",
        "",
    ])
    func conversation(message: String) {
        #expect(read(message) == "")
    }

    @Test(arguments: [
        ("Get milk and bread but we have plenty of butter, no eggs either", "Milk | Bread"),
        ("We already have eggs, butter and cheese. Need bread", "Bread"),
        ("we have eggs but need milk", "Milk"),
        ("we have eggs but no milk", "Milk"),
        ("there's no milk left", "Milk"),
        ("No more milk!", "Milk"),
        ("Get hamburger buns but no onions", "Hamburger buns"),
        ("Get milk and eggs. Actually we have eggs", "Milk"),
        ("don't get chips, get pretzels instead of them", "Pretzels"),
    ])
    func thingsNotToBuy(message: String, expected: String) {
        #expect(read(message) == expected)
    }

    @Test(arguments: [
        ("Honey, can you get milk?", "Milk"),
        ("Honey can you get milk?", "Milk"),
        ("Ginger, could you buy eggs and bread", "Eggs | Bread"),
        ("Hey pumpkin, we need bread", "Bread"),
        ("Honey, milk and eggs", "Honey | Milk | Eggs"),
    ])
    func namesThatSoundLikeFood(message: String, expected: String) {
        #expect(read(message) == expected)
    }
}

@Suite struct UnknownWordTests {
    @Test func trustedNextToKnownGroceries() {
        #expect(read("Can you get milk, za'atar and eggs") == "Milk | Za'atar | Eggs")
        #expect(read("milk, za'atar, eggs") == "Milk | Za'atar | Eggs")
        #expect(read("get 2 bags of furikake") == "Furikake × 2 bags")
    }

    @Test func uncertainOnTheirOwn() {
        #expect(read("Can you get za'atar?") == "Za'atar?")
        #expect(read("pick up the balloons") == "Balloons?")
    }

    @Test func ignoredWhenNobodyAsked() {
        #expect(read("Practice ended early") == "")
        #expect(read("Love, Mom") == "")
    }

    @Test func trustedWhenTypedIntoTheList() {
        #expect(describe(MessageReader.readList("za'atar")) == "Za'atar")
        #expect(describe(MessageReader.readList("2 balloons, tape")) == "Balloons × 2 | Tape")
    }
}

@Suite struct ListTests {
    @Test func oneItemPerLine() {
        #expect(
            read(
                """
                Milk
                Eggs (large)
                3 avocados
                Za'atar
                Bread x2
                """) == "Milk | Eggs (large) | Avocados × 3 | Za'atar | Bread × 2")
    }

    @Test func bulletsAndNumbers() {
        #expect(read("- milk\n- furikake\n• 2 lbs. ground beef") == "Milk | Furikake | Ground beef × 2 lb")
        #expect(read("1. Milk\n2. Gochujang\n3) Eggs") == "Milk | Gochujang | Eggs")
        #expect(read("[ ] milk\n[x] eggs") == "Milk | Eggs")
    }

    @Test func headings() {
        #expect(read("Groceries:\nMilk\nEggs\nThanks!!") == "Milk | Eggs")
        #expect(read("Can you get these:\nmilk\neggs") == "Milk | Eggs")
        #expect(read("For tacos: tortillas, ground beef, salsa") == "Tortillas | Ground beef | Salsa")
        #expect(read("Costco: paper towels, water") == "Paper towels | Water")
    }

    @Test func detailsAfterAColonOrDash() {
        #expect(read("Milk - whole\nYogurt - plain") == "Milk (whole) | Yogurt (plain)")
        #expect(read("Eggs: 2 dozen\nMilk - 1 gallon") == "Eggs × 2 dozen | Milk × 1 gallon")
    }

    @Test func emoji() {
        #expect(read("🥛🥚🍞") == "Milk | Eggs | Bread")
        #expect(read("🥑🥑🥑") == "Avocados × 3")
        #expect(read("we need 🥛 and 🥚 x12") == "Milk | Eggs × 12")
        #expect(read("Milk 🥛, eggs 🥚") == "Milk | Eggs")
    }

    @Test func theSameThingTwiceIsListedOnce() {
        #expect(read("Milk, eggs and an egg. Oh and 2 milk") == "Milk × 2 | Eggs")
        #expect(read("1 gallon of milk and 2 cartons of milk") == "Milk × 1 gallon | Milk × 2 cartons")
    }

    @Test func copiedChatsKeepTheSender() {
        let requests = MessageReader.read(
            """
            [12/28/26, 10:32:15 AM] Ana: Can you get milk
            [12/28/26, 10:33:02 AM] Ana: and eggs
            [12/28/26, 10:40:11 AM] Ben Ortiz: chips please!
            """)
        #expect(describe(requests) == "Milk | Eggs | Chips")
        #expect(requests.map(\.requester) == ["Ana", "Ana", "Ben Ortiz"])
        #expect(MessageReader.read("28/12/2026, 10:32 - Ana: leche").first?.requester == "Ana")
    }
}

@Suite struct SpanishMessageTests {
    @Test(arguments: [
        ("Porfa compra leche, huevos, 2 kilos de tomates y pan. Gracias!", "Leche | Huevos | Tomates × 2 kg | Pan"),
        ("Hola amor, puedes traer una docena de huevos y papel de baño cuando regreses?", "Huevos × 1 dozen | Papel de baño"),
        ("Se acabó el café y faltan tortillas", "Café | Tortillas"),
        ("Ya no hay leche, compra también jugo de naranja", "Leche | Jugo de naranja"),
        ("No compres pan, ya tenemos. Trae jamón", "Jamón"),
        ("Necesitamos comida para perro y jabón para platos", "Comida para perro | Jabón para platos"),
        ("tráeme unos aguacates de camino a casa porfa", "Aguacates"),
        ("Leche y pan", "Leche | Pan"),
        ("Voy en camino, te quiero", ""),
        (
            "Mijo pasa al super por favor y compra tortillas de maíz, crema, queso fresco y aguacates maduros",
            "Tortillas de maíz | Crema | Queso fresco | Aguacates maduros"
        ),
        ("Falta papel higiénico, detergente y 3 latas de atún", "Papel higiénico | Detergente | Atún × 3 cans"),
        ("¿Puedes comprar una bolsa de arroz y 2 litros de leche?", "Arroz × 1 bag | Leche × 2 L"),
        ("Oye no hay huevos ni leche", "Huevos | Leche"),
        ("Trae pan por favor, y café si se acabó", "Pan | Café"),
        ("Get leche y huevos", "Leche | Huevos"),
    ])
    func requests(message: String, expected: String) {
        #expect(read(message) == expected)
    }
}
