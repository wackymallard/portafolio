import Foundation

/// How much of something: "2 loaves", "½ gallon", "3", or just words like "a few".
public struct Quantity: Equatable, Sendable {
    public var amount: Double?
    /// Singular, for example "loaf" or "lb".
    public var unit: String?

    public init(amount: Double? = nil, unit: String? = nil) {
        self.amount = amount
        self.unit = unit
    }

    /// Reads what someone typed in a quantity field. Text that isn't a number is kept as it is.
    public init?(text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let words = Token.words(in: trimmed)
        if let whole = Self.whole(words) {
            self = whole
        } else {
            self.init(unit: trimmed)
        }
    }

    public var text: String {
        guard let amount else { return unit ?? "" }
        let number = Self.format(amount)
        guard let unit else { return number }
        return "\(number) \(amount > 1 ? Unit.plural(of: unit) : unit)"
    }

    /// False for amounts like 2 bags and 1 lb, where neither one is more.
    public static func areComparable(_ first: Quantity?, _ second: Quantity?) -> Bool {
        guard let first, let second, first != second else { return true }
        return first.unit == second.unit && first.amount != nil && second.amount != nil
    }

    /// Combines two requests for the same thing. The larger amount wins rather than the sum,
    /// so reading the same message twice changes nothing.
    public static func larger(_ first: Quantity?, _ second: Quantity?) -> Quantity? {
        guard let first else { return second }
        guard let second else { return first }
        return (second.amount ?? 0) > (first.amount ?? 0) ? second : first
    }

    private static func format(_ amount: Double) -> String {
        let whole = amount.rounded(.down)
        let fractions: [(Double, String)] = [(0.25, "¼"), (1 / 3, "⅓"), (0.5, "½"), (2 / 3, "⅔"), (0.75, "¾")]
        if let fraction = fractions.first(where: { abs(amount - whole - $0.0) < 0.01 }) {
            return whole == 0 ? fraction.1 : String(Int(whole)) + fraction.1
        }
        return amount.formatted(
            .number.precision(.fractionLength(0...2)).grouping(.never).locale(Locale(identifier: "en_US_POSIX")))
    }
}

// MARK: Reading quantities

extension Quantity {
    /// The words are a quantity and nothing else, as in "2 lbs" or "x3".
    static func whole(_ words: [Token]) -> Quantity? {
        guard let leading = leading(words[...]), leading.count == words.count else { return nil }
        return leading.quantity
    }

    /// "2 loaves of" in "2 loaves of bread".
    static func leading(_ words: ArraySlice<Token>) -> (quantity: Quantity, count: Int)? {
        var reader = Reader(words)
        guard let quantity = reader.leading() else { return nil }
        return (quantity, reader.position - words.startIndex)
    }

    /// "2 lbs" in "ground beef 2 lbs". Always leaves at least one word for the name.
    static func trailing(_ words: ArraySlice<Token>) -> (quantity: Quantity, count: Int)? {
        for count in [4, 3, 2, 1] where words.count > count {
            let tail = words.suffix(count)
            // "Bread 1 loaf" is a quantity. "Garlic bread a few" isn't how anyone writes.
            guard let first = tail.first?.key, first == "x" || first.contains(where: \.isNumber) || Numbers.words[first] != nil
            else { continue }
            guard let leading = leading(tail), leading.count == count else { continue }
            // "Diapers size 4" and "Formula 409" aren't amounts.
            let previous = words[tail.startIndex - 1].key
            if ["size", "talla", "number", "type", "v"].contains(previous) { return nil }
            if leading.quantity.unit == nil, (leading.quantity.amount ?? 0) > 48 { return nil }
            return leading
        }
        return nil
    }

    private struct Reader {
        let words: ArraySlice<Token>
        var position: Int

        init(_ words: ArraySlice<Token>) {
            self.words = words
            position = words.startIndex
        }

        func key(_ offset: Int = 0) -> String? {
            words.indices.contains(position + offset) ? words[position + offset].key : nil
        }

        mutating func leading() -> Quantity? {
            guard let first = key(), !Numbers.isProductName(words) else { return nil }
            if Numbers.articles.contains(first) {
                position += 1
                return afterArticle()
            }
            if first == "few" || first == "unos" && key(1) == "cuantos" || first == "unas" && key(1) == "cuantas" {
                position += first == "few" ? 1 : 2
                skipOf()
                return Quantity(unit: "a few")
            }
            if let number = number() { return counted(number) }
            // "Box of tissues"
            if let unit = Unit.named(first), isOf(key(1)) {
                position += 2
                return Quantity(amount: 1, unit: unit)
            }
            return nil
        }

        private mutating func afterArticle() -> Quantity? {
            guard let next = key() else { return nil }
            if next == "few" {
                position += 1
                skipOf()
                return Quantity(unit: "a few")
            }
            if let number = number() { return counted(number) }
            if next == "dozen" || next == "docena" {
                position += 1
                skipOf()
                return Quantity(amount: 1, unit: "dozen")
            }
            // "A can of beans", but not "a can opener".
            if let unit = Unit.named(next), isOf(key(1)) {
                position += 2
                return Quantity(amount: 1, unit: unit)
            }
            if Numbers.sizes.contains(next), let unit = key(1).flatMap(Unit.named), isOf(key(2)) {
                position += 3
                return Quantity(amount: 1, unit: "\(next) \(unit)")
            }
            return nil
        }

        private mutating func counted(_ number: Numbers.Reading) -> Quantity {
            var amount = number.value
            if let unit = number.unit { return packaged(amount, unit) }
            while let next = key(), ["more", "mas", "x", "extra"].contains(next) { position += 1 }
            if amount == 0.5, let next = key(), Numbers.articles.contains(next) { position += 1 }

            var unit: String?
            let start = position
            if let size = self.number() {
                // "2 14oz cans", "2 12-packs"
                if let sizeUnit = size.unit, sizeUnit.hasSuffix("-pack") {
                    unit = sizeUnit
                } else if size.unit == nil, key().flatMap(Unit.named) == "pack" {
                    position += 1
                    unit = "\(Quantity.format(size.value))-pack"
                } else if let sizeUnit = size.unit ?? key().flatMap(Unit.named) {
                    if size.unit == nil { position += 1 }
                    if let container = key().flatMap(Unit.named) {
                        position += 1
                        unit = "\(Quantity(amount: size.value, unit: sizeUnit).text) \(container)"
                    }
                }
                if unit == nil { position = start }
            } else if let next = key(), let named = Unit.named(next) {
                position += 1
                if named == "pack", next == "pack" || next == "pk", amount > 1 {
                    // "12 pack of soda" is one pack of twelve.
                    unit = "\(Quantity.format(amount))-pack"
                    amount = 1
                } else {
                    return packaged(amount, named)
                }
            } else if let next = key(), Numbers.sizes.contains(next), let named = key(1).flatMap(Unit.named) {
                position += 2
                unit = "\(next) \(named)"
            }
            skipOf()
            return Quantity(amount: amount, unit: unit)
        }

        /// "2 lb" is an amount, but in "2 lb bag of potatoes" it's the size of one bag.
        private mutating func packaged(_ amount: Double, _ unit: String) -> Quantity {
            if let container = key().flatMap(Unit.named), isOf(key(1)) {
                position += 2
                return Quantity(amount: 1, unit: "\(Quantity(amount: amount, unit: unit).text) \(container)")
            }
            skipOf()
            return Quantity(amount: amount, unit: unit)
        }

        private mutating func number() -> Numbers.Reading? {
            guard let first = key() else { return nil }
            if first == "x", let next = key(1), let value = Numbers.digits(next) {
                position += 2
                return .init(value: value)
            }
            if ["half", "medio", "media"].contains(first) {
                guard key(1) != "and", key(1) != "n" else { return nil }
                position += 1
                return .init(value: 0.5)
            }
            if first == "couple" || first == "par" {
                position += 1
                skipOf()
                return .init(value: 2)
            }
            guard var reading = Numbers.reading(first) else { return nil }
            position += 1
            if reading.unit == nil {
                if let next = key(), let fraction = Numbers.fraction(next), reading.value == reading.value.rounded() {
                    // "1 1/2"
                    position += 1
                    reading.value += fraction
                } else if key() == "or" || key() == "o", let upper = key(1).flatMap(Numbers.reading) {
                    // "2 or 3"
                    position += 2
                    reading = upper
                }
            }
            return reading
        }

        private func isOf(_ word: String?) -> Bool { word == "of" || word == "de" }

        private mutating func skipOf() {
            if isOf(key()), words.indices.contains(position + 1) { position += 1 }
        }
    }
}

private enum Numbers {
    struct Reading {
        var value: Double
        /// Set when it was written as one word, like "2lb".
        var unit: String?
    }

    static let articles: Set = ["a", "an", "un", "una"]
    static let sizes: Set = ["big", "large", "small", "little", "medium", "huge", "giant", "grande", "grandes", "chica", "chico"]
    static let words: [String: Double] = [
        "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
        "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20,
        // "Once" is left out because it's far more often the English word.
        "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7, "ocho": 8, "nueve": 9, "diez": 10,
        "doce": 12,
    ]

    /// Names that start with a number.
    static func isProductName(_ words: ArraySlice<Token>) -> Bool {
        let start = words.prefix(2).map(\.key).joined(separator: " ")
        return [
            "7 up", "3 musketeers", "5 hour", "5 gum", "7 grain", "9 grain", "12 grain", "one a", "v 8", "half and", "half n",
        ].contains(start)
    }

    static func reading(_ word: String) -> Reading? {
        if let value = words[word] ?? digits(word) ?? fraction(word) { return Reading(value: value) }
        if let match = word.wholeMatch(of: /x(\d{1,2})|(\d{1,2})x/) {
            return (match.output.1 ?? match.output.2).flatMap { Double($0) }.map { Reading(value: $0) }
        }
        // "2-3 avocados": enough for the most they might want.
        if let match = word.wholeMatch(of: /\d{1,2}-(\d{1,2})/) { return Double(match.output.1).map { Reading(value: $0) } }
        // "2lb", "500g", "12-pack"
        if let match = word.wholeMatch(of: /(\d+(?:\.\d+)?)-?([a-z]+)/), let value = Double(match.output.1),
            let unit = Unit.named(String(match.output.2))
        {
            return unit == "pack" ? Reading(value: 1, unit: "\(match.output.1)-pack") : Reading(value: value, unit: unit)
        }
        return nil
    }

    static func digits(_ word: String) -> Double? {
        word.wholeMatch(of: /\d{1,3}(?:\.\d+)?/) == nil ? nil : Double(word)
    }

    static func fraction(_ word: String) -> Double? {
        if let match = word.wholeMatch(of: /(\d)\/(\d)/), let top = Double(match.output.1), let bottom = Double(match.output.2),
            bottom > 0
        {
            return top / bottom
        }
        // "½" and "1½"
        guard let last = word.last, last.isNumber, !last.isWholeNumber, let part = last.unicodeScalars.first?.properties.numericValue
        else { return nil }
        let whole = word.dropLast()
        return whole.isEmpty ? part : Double(whole).map { $0 + part }
    }
}

enum Unit {
    /// Singular, plural, and the other ways to write it.
    private static let all: [(String, String, String)] = [
        ("lb", "lb", "lbs pound pounds libra libras"),
        ("oz", "oz", "ounce ounces onza onzas"),
        ("g", "g", "gr grs gram grams gramo gramos"),
        ("kg", "kg", "kgs kilo kilos kilogramo kilogramos"),
        ("L", "L", "l lt lts liter liters litre litres litro litros"),
        ("ml", "ml", "mls"),
        ("gallon", "gallons", "gal gals galon galones"),
        ("quart", "quarts", "qt qts"),
        ("pint", "pints", "pt pts"),
        ("cup", "cups", "taza tazas"),
        ("dozen", "dozen", "doz dozens docena docenas"),
        ("count", "count", "ct"),
        ("loaf", "loaves", ""),
        ("bag", "bags", "bolsa bolsas"),
        ("box", "boxes", "caja cajas"),
        ("can", "cans", "lata latas"),
        ("jar", "jars", "frasco frascos"),
        ("bottle", "bottles", "botella botellas"),
        ("carton", "cartons", "cartones"),
        ("pack", "packs", "pk pks pkg pkgs package packages packet packets paquete paquetes"),
        ("bunch", "bunches", "manojo manojos"),
        ("head", "heads", "cabeza cabezas"),
        ("roll", "rolls", "rollo rollos"),
        ("tub", "tubs", ""),
        ("tube", "tubes", "tubo tubos"),
        ("case", "cases", ""),
        ("container", "containers", ""),
        ("stick", "sticks", ""),
        ("bar", "bars", "barra barras"),
        ("jug", "jugs", ""),
        ("slice", "slices", "rebanada rebanadas"),
        ("piece", "pieces", "pieza piezas"),
        ("pair", "pairs", ""),
        ("tray", "trays", "charola charolas"),
        ("block", "blocks", ""),
    ]

    private static let names: [String: String] = Dictionary(
        all.flatMap { singular, plural, others in
            ([singular.lowercased(), plural.lowercased()] + others.split(separator: " ").map(String.init)).map { ($0, singular) }
        }, uniquingKeysWith: { first, _ in first })
    private static let plurals = Dictionary(uniqueKeysWithValues: all.map { ($0.0, $0.1) })

    static func named(_ word: String) -> String? { names[word] }

    static func isAbbreviation(_ word: String) -> Bool {
        ["lb", "lbs", "oz", "gal", "qt", "pt", "pkg", "pkgs", "pk", "ct", "doz", "kg", "gr", "lt", "lts", "ml"].contains(word)
    }

    /// Changes only the last word, so "14 oz can" becomes "14 oz cans".
    static func plural(of unit: String) -> String {
        if unit.hasSuffix("-pack") { return unit + "s" }
        var words = unit.split(separator: " ").map(String.init)
        guard let last = words.popLast(), let plural = plurals[last] else { return unit }
        return (words + [plural]).joined(separator: " ")
    }
}
