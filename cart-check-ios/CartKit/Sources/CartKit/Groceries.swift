/// What the app knows about groceries: which words are things to buy, and their aisles.
enum Groceries {
    struct Match {
        let aisle: Aisle
        /// Where the known words are.
        let range: Range<Int>
    }

    /// Finds the word that says what a thing is: "sauce" in "tomato sauce", "jugo" in "jugo de naranja".
    static func match(_ words: [Token]) -> Match? {
        var best: Match?
        // English names end with what the thing is. Spanish names, and "yogurt with fruit", start with it.
        let startsWithNoun = words.contains { ["de", "del", "para", "con", "al", "sin", "with", "in"].contains($0.key) }

        for start in words.indices {
            for end in stride(from: min(start + longestName, words.count), to: start, by: -1) {
                guard let aisle = aisle(of: words[start..<end]) else { continue }
                if best == nil || (!startsWithNoun && end > best!.range.upperBound) {
                    best = Match(aisle: aisle, range: start..<end)
                }
                break
            }
        }
        guard let best else { return nil }
        let keys = Set(words.map(\.key))
        if !keys.isDisjoint(with: ["frozen", "congelado", "congelada", "congelados", "congeladas"]) {
            return Match(aisle: .frozen, range: best.range)
        }
        if !keys.isDisjoint(with: ["canned", "enlatado", "enlatada", "enlatados"]) {
            return Match(aisle: .pantry, range: best.range)
        }
        return best
    }

    /// Where the first known grocery is, reading from the left.
    static func firstMatch(_ words: [Token]) -> Range<Int>? {
        for start in words.indices {
            for end in stride(from: min(start + longestName, words.count), to: start, by: -1)
            where aisle(of: words[start..<end]) != nil {
                return start..<end
            }
        }
        return nil
    }

    /// Only for the words taken together, so "tomato sauce" has one and "red tomato" doesn't.
    private static func aisle(of words: ArraySlice<Token>) -> Aisle? {
        if words.count == 1, let word = words.first, let exact = exactWords[word.text.lowercased()] { return exact }
        return aisles[words.map { stem($0.key) }.joined(separator: " ")]
    }

    /// Singular and plural come out the same: "berries" and "berry", "tomatoes" and "tomato".
    /// The result is only for comparing, so it doesn't have to be a real word.
    static func stem(_ word: String) -> String {
        if let singular = irregularPlurals[word] { return singular }
        var word = word
        if word.count > 3, word.hasSuffix("s"), !word.hasSuffix("ss"), !word.hasSuffix("us") { word.removeLast() }
        if word.count > 3, ["che", "she", "xe", "sse", "oe"].contains(where: word.hasSuffix) { word.removeLast() }
        if word.count > 2, word.hasSuffix("ie") { word = word.dropLast(2) + "y" }
        return word
    }

    private static let irregularPlurals = [
        "loaves": "loaf", "leaves": "leaf",
        "limones": "limon", "melones": "melon", "camarones": "camaron", "champinones": "champinon", "jamones": "jamon",
        "salmones": "salmon", "pimentones": "pimenton", "panes": "pan", "nueces": "nuez", "frijoles": "frijol",
        "jabones": "jabon", "cereales": "cereal", "panales": "panal", "atunes": "atun", "coles": "col",
        "servilletas": "servilleta", "yogures": "yogur",
    ]

    /// Words whose meaning depends on exactly how they're written.
    private static let exactWords: [String: Aisle] = [
        "peppers": .produce, "dates": .produce, "lays": .snacks, "lay's": .snacks, "té": .drinks,
    ]

    private static let aisles: [String: Aisle] = {
        var aisles: [String: Aisle] = [:]
        for (aisle, names) in names {
            for name in names.split(whereSeparator: { $0 == "," || $0.isNewline }) {
                let key = name.split(separator: " ").map { stem(Token.fold(String($0))) }.joined(separator: " ")
                if !key.isEmpty { aisles[key] = aisle }
            }
        }
        return aisles
    }()

    private static let longestName = 4

    // To teach the app a new item, add it to its aisle. Singular or plural doesn't matter.
    private static let names: [(Aisle, String)] = [
        (
            .produce,
            """
            apple, apricot, artichoke, arugula, asparagus, avocado, avo, banana, basil, bean sprout, beet, bell pepper,
            berry, blackberry, blueberry, bok choy, broccoli, broccolini, brussel sprout, brussels sprout, butternut squash,
            cabbage, cantaloupe, carrot, cauliflower, celery, chard, cherry, chive, cilantro, clementine, coconut, collard green,
            coleslaw mix, corn, corn on the cob, cranberry, cucumber, dill, dragonfruit, edamame, eggplant, endive, fennel, fig,
            fruit, garlic, ginger, grape, grapefruit, green bean, green onion, green pepper, green, guava, herb, honeydew,
            iceberg, jalapeno, jicama, kale, kiwi, leek, lemon, lemongrass, lettuce, lime, mandarin, mango, medjool date, melon, mint,
            mushroom, nectarine, okra, onion, orange, papaya, parsley, parsnip, pea, pea pod, peach, pear, persimmon, pineapple,
            plantain, plum, pomegranate, poblano, potato, pumpkin, radicchio, radish, raspberry, red pepper, romaine, rosemary,
            russet, rutabaga, salad, salad mix, scallion, serrano, shallot, snap pea, snow pea, spinach, spring mix, sprout, squash,
            strawberry, sweet potato, tangerine, thyme, tomatillo, tomato, turnip, vegetable, veggy, watercress, watermelon,
            yam, yellow pepper, yuca, zucchini, tofu,
            aguacate, ajo, albahaca, apio, arandano, berenjena, betabel, brocoli, calabacin, calabacita, calabaza, cebolla,
            cebollin, cereza, champinon, chayote, chile, chile poblano, chile serrano, ciruela, col, coliflor, durazno, ejote, elote,
            ensalada, esparrago, espinaca, frambuesa, fresa, fruta, guayaba, hongo, jengibre, jitomate, lechuga, limon,
            mandarina, manzana, maracuya, melocoton, mora, naranja, nopal, papa, patata, pepino, pera, perejil, pimiento, pina,
            pina fresca, platano, rabano, repollo, romero, sandia, tomate, tomillo, toronja, uva, verdura, yuca, zanahoria, zarzamora
            """
        ),
        (
            .bakery,
            """
            bagel, baguette, bread, brioche, bun, cake, ciabatta, cinnamon roll, croissant, cupcake, donut, doughnut, english muffin,
            flatbread, focaccia, garlic bread, muffin, naan, pastry, pie, pita, pita bread, roll, sourdough, tortilla, wrap, birthday cake,
            bolillo, concha, pan, pan dulce, pan de caja, pan tostado, pastel, telera, tostada
            """
        ),
        (
            .meat,
            """
            anchovy, bacon, beef, bologna, bratwurst, brat, brisket, catfish, chicken, chicken breast, chicken thigh, chicken wing, chop,
            chorizo, clam, cod, cold cut, crab, deli meat, drumstick, fillet, fish, flank, ground beef, ground meat, ground turkey, ham,
            hamburger, hamburger meat, hot dog, hotdog, jerky, kielbasa, lamb, lobster, lunch meat, meat, meatball, mussel, oyster,
            pastrami, pepperoni, pork, pork chop, pot roast, prosciutto, rib, ribeye, roast, rotisserie chicken, salami, salmon,
            sausage, scallop, shrimp, sirloin, steak, tilapia, trout, turkey, veal, wing,
            arrachera, bistec, camaron, carne, carne molida, carne asada, cerdo, chuleta, costilla, filete, jamon, marisco, milanesa,
            muslo de pollo, pavo, pechuga, pescado, pollo, puerco, res, salchicha, tocino
            """
        ),
        (
            .dairy,
            """
            brie, butter, buttermilk, cheddar, cheese, chobani, coffee creamer, cottage cheese, cream, cream cheese, creamer, egg,
            egg white, feta, ghee, goat cheese, gouda, greek yogurt, half and half, half n half, half half, heavy cream, kefir, margarine,
            milk, mozzarella, parmesan, parm, provolone, ricotta, sour cream, string cheese, swiss, whipped cream, whipping cream,
            yogurt, yoghurt, biscuit dough, cookie dough, chocolate milk,
            crema, huevo, leche, mantequilla, margarina, media crema, queso, requeson, yogur
            """
        ),
        (
            .pantry,
            """
            agave, alfredo, almond butter, applesauce, apple sauce, baking powder, baking soda, barley, bay leaf, bbq sauce, bean,
            black pepper, canned food, bouillon, bread crumb, breadcrumb, broth, brown sugar, cake mix, brownie mix, caper, cereal, cheerio,
            chickpea, chili, chili powder, chocolate chip, cinnamon, coconut milk, condensed milk, condiment, cooking spray, corn starch,
            cornmeal, cornstarch, couscous, crouton, cumin, curry, curry paste, dressing, evaporated milk, extract, fish sauce, flour,
            garlic powder, granola, gravy, honey, horseradish, hot sauce, hummus, jam, jelly, ketchup, kimchi, lasagna, lentil, mac,
            mac and cheese, mac n cheese, macaroni, maple syrup, marinade, marinara, mayo, mayonnaise, molasses, mustard, noodle, nutella,
            oat, oatmeal, oil, olive, olive oil, onion powder, oregano, paprika, pancake mix, pasta, pasta sauce, pb, peanut butter,
            pepper, pesto, pickle, polenta, quinoa, ramen, raisin, ranch, relish, rice, salsa, salt, sauce, seasoning, sesame oil, soup,
            soy sauce, spaghetti, spice, splenda, sriracha, stevia, stock, stuffing, sugar, syrup, taco seasoning, taco shell, tahini, tajin,
            teriyaki, tomato paste, tomato sauce, tuna, turmeric, vanilla extract, vinegar, worcestershire, yeast, yellow mustard, ramen noodle,
            aceite, aceituna, arroz, atun, avena, azucar, caldo, canela, catsup, comino, crema de cacahuate, espagueti, especia, fideo,
            frijol, garbanzo, gelatina, harina, knorr, lenteja, maicena, masa, mayonesa, mermelada, miel, mole, mostaza, pimienta,
            pure de tomate, sal, salsa verde, sopa, vinagre
            """
        ),
        (
            .snacks,
            """
            almond, animal cracker, applesauce pouch, beef jerky, brownie, candy, cashew, cheez it, cheeto, chip, chocolate, cookie, cracker,
            dorito, dried fruit, frito, fruit snack, goldfish, goldfish cracker, graham cracker, granola bar, gum, gummy, jello, jelly bean, kind bar,
            m&m, marshmallow, nut, oreo, peanut, peanut butter cup, pecan, pistachio, popcorn, potato chip, pretzel, protein bar,
            pudding, reese, rice cake, skittle, snack, snickers, sunflower seed, tortilla chip, trail mix, walnut, 3 musketeer,
            botana, cacahuate, chicle, dulce, galleta, nuez, paleta, palomita, papitas, sabrita, totopo
            """
        ),
        (
            .drinks,
            """
            7 up, 7up, almond juice, apple cider, apple juice, beer, celsius, champagne, coconut water, coffee, coffee bean, coffee pod, coke, cola,
            cold brew, cream soda, creme soda, diet coke, dr pepper, drink, espresso, fanta, gatorade, ginger ale, hot chocolate, ice tea, iced tea,
            juice, juice box, k cup, kcup, kombucha, la croix, lacroix, lemonade, liquid iv, matcha, mountain dew, oj, pepsi, prosecco, red bull,
            root beer, seltzer, soda, sparkling water, sprite, tea, tequila, tonic, v8, vodka, water, whiskey, wine, rum, gin, 5 hour energy,
            agua, agua mineral, cafe, cerveza, chocolate abuelita, coca, coca cola, horchata, jamaica, jugo, limonada, refresco, te verde, te negro,
            te de manzanilla, vino
            """
        ),
        (
            .household,
            """
            air freshener, all purpose cleaner, aluminum foil, ant trap, battery, birthday card, bleach, broom, candle, card, charcoal, cleaner,
            cleaning supply, clorox, clorox wipe, coffee filter, cup, detergent, dish soap, dishwasher detergent, dishwasher pod, dishwasher tablet,
            disinfectant, dryer sheet, duct tape, fabric softener, flower, foil, fork, freezer bag, garbage bag, gift bag, gift card, glad bag, ice pack,
            kleenex, knife, laundry detergent, laundry pod, laundry soap, light bulb, lightbulb, lighter, lysol, match, mop, napkin, paper bag,
            paper cup, paper plate, paper towel, parchment paper, plastic bag, plastic cup, plastic fork, plastic spoon, plastic wrap, plate,
            rubber glove, sandwich bag, saran wrap, scrubber, sponge, spoon, straw, swiffer, tape, tide, tide pod, tin foil, tissue, tissue paper,
            toilet cleaner, toilet paper, toothpick, tp, trash bag, windex, wrapping paper, ziplock, ziplock bag, ziploc, ziploc bag, aa battery,
            aaa battery, soap pod, wipe,
            aluminio, papel aluminio, bolsa de basura, bolsas para basura, cloro, detergente, encendedor, escoba, esponja, fabuloso, foco, jabon para platos,
            jabon para trastes, jabon de trastes, jabon para ropa, jabon de ropa, limpiador, papel de bano, papel higienico, papel de cocina,
            pila, pinol, plato, servilleta, servitoalla, suavizante, toallas de papel, trapeador, vaso, vela, velas, cerillo
            """
        ),
        (
            .health,
            """
            advil, allergy medicine, allergy pill, antacid, aspirin, band aid, bandaid, bandage, bar soap, benadryl, body lotion, body wash, bubble bath,
            chapstick, claritin, cold medicine, conditioner, contact solution, cotton ball, cough drop, cough syrup, dayquil, deodorant, epsom salt,
            face cream, face wash, floss, hair dye, hair gel, hair spray, hairspray, hair tie, hand cream, hand sanitizer, hand soap, head and shoulders,
            ibuprofen, lip balm, listerine, lotion, makeup, makeup remover, makeup wipe, medicine, melatonin, moisturizer, mouthwash, nail polish,
            nyquil, ointment, one a day, pad, pepto, pill, prescription, q tip, qtip, razor, sanitizer, shampoo, shaving cream, soap, sunblock, sunscreen,
            tampon, toothbrush, toothpaste, tums, tylenol, vitamin, vitamin c,
            acondicionador, aspirina, cepillo de dientes, champu, crema para manos, crema corporal, curita, desodorante, enjuague bucal, hilo dental, jabon,
            medicina, pasta dental, pasta de dientes, pastilla, protector solar, rastrillo, toallas femeninas, vitamina
            """
        ),
        (
            .baby,
            """
            baby food, baby formula, baby lotion, baby oil, baby powder, baby shampoo, baby wash, baby wipe, diaper, diaper cream, formula, huggy, pacifier,
            pampers, pull ups, wet wipe,
            comida de bebe, comida para bebe, gerber, panal, toallitas, toallitas humedas, toallitas de bebe, toallitas para bebe, formula para bebe,
            leche de formula
            """
        ),
        (
            .pets,
            """
            bird seed, birdseed, cat food, cat litter, cat treat, chew toy, dog bone, dog food, dog treat, fish food, kibble, kitty litter, litter, pet food,
            poop bag, puppy food, puppy pad, wet food, food for the dog, food for the cat,
            alimento para perro, alimento para gato, arena para gato, arena de gato, comida de perro, comida de gato, comida para perro, comida para gato,
            comida para perros, comida para gatos, comida para el perro, comida para el gato, comida para los perros, comida para los gatos, croqueta
            """
        ),
        (
            .frozen,
            """
            dumpling, egg roll, eggo, fish stick, french fry, fry, frozen dinner, frozen fruit, frozen pizza, frozen vegetable, hot pocket, ice, ice cream,
            ice cream bar, ice cream sandwich, ice cube, nugget, chicken nugget, pizza, pizza roll, popsicle, sherbet, sorbet, tater tot, waffle,
            helado, hielo, nieve, papas a la francesa, papas fritas
            """
        ),
        (.other, "grocery bag, ice chest"),
    ]
}

extension Groceries {
    /// People do text 🥛🥚🍞 and mean it. Faces, hearts and party emoji aren't here on purpose.
    static func name(forEmoji emoji: String) -> String? {
        // Some emoji come with or without an invisible character at the end.
        emoji.unicodeScalars.first.flatMap { namesByEmoji[$0] }
    }

    private static let namesByEmoji: [Unicode.Scalar: String] = [
        "🥛": "Milk", "🥚": "Eggs", "🍳": "Eggs", "🍞": "Bread", "🥖": "Baguette", "🥐": "Croissants", "🥯": "Bagels", "🧀": "Cheese",
        "🧈": "Butter", "🥓": "Bacon", "🥩": "Steak", "🍗": "Chicken", "🍖": "Meat", "🐟": "Fish", "🍤": "Shrimp", "🦐": "Shrimp",
        "🌭": "Hot dogs", "🍎": "Apples", "🍏": "Green apples", "🍐": "Pears", "🍊": "Oranges", "🍋": "Lemons", "🍌": "Bananas",
        "🍉": "Watermelon", "🍇": "Grapes", "🍓": "Strawberries", "🫐": "Blueberries", "🍈": "Melon", "🍒": "Cherries", "🍑": "Peaches",
        "🥭": "Mangoes", "🍍": "Pineapple", "🥥": "Coconut", "🥝": "Kiwis", "🍅": "Tomatoes", "🥑": "Avocados", "🍆": "Eggplant",
        "🥔": "Potatoes", "🥕": "Carrots", "🌽": "Corn", "🌶": "Chili peppers", "🫑": "Bell peppers", "🥒": "Cucumber", "🥬": "Lettuce",
        "🥦": "Broccoli", "🧄": "Garlic", "🧅": "Onions", "🍄": "Mushrooms", "🥜": "Peanuts", "🍯": "Honey", "🍚": "Rice", "🍝": "Pasta",
        "🥫": "Canned food", "🍕": "Pizza", "🍟": "French fries", "🍦": "Ice cream", "🍨": "Ice cream", "🍪": "Cookies", "🍫": "Chocolate",
        "🍬": "Candy", "🍿": "Popcorn", "🥨": "Pretzels", "☕": "Coffee", "🍵": "Tea", "🧃": "Juice boxes", "🍺": "Beer", "🍷": "Wine",
        "🥤": "Soda", "🧊": "Ice", "🧻": "Toilet paper", "🧼": "Soap", "🧴": "Lotion", "🧽": "Sponges", "🔋": "Batteries",
    ]
}
