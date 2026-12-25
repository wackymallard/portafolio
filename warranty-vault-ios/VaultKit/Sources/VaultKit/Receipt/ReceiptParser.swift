import Foundation

/// What a receipt says, as far as it could be read. Everything here is a suggestion
/// for the owner to check, so a field is left empty rather than filled with a wild guess.
public struct ReceiptReading: Equatable, Sendable {
    public struct Item: Hashable, Sendable {
        public let name: String
        public let price: Decimal

        public init(name: String, price: Decimal) {
            self.name = name
            self.price = price
        }
    }

    public var store: String?
    public var purchaseDay: CalendarDay?
    /// Priciest first, because that's usually the one with a warranty worth tracking.
    public var items: [Item] = []
    public var total: Decimal?
    /// Nil when the receipt only shows a "$", which many countries use.
    public var currency: String?
    public var term: WarrantyTerm?
    public var serialNumber: String?

    public init() {}
}

/// Picks the useful facts out of the text of a receipt, in English or Spanish.
public struct ReceiptParser: Sendable {
    private let today: CalendarDay
    private let dayFirst: Bool

    /// - Parameter dayFirst: Whether 03/04 means 3 April where the owner lives.
    public init(today: CalendarDay, dayFirst: Bool) {
        self.today = today
        self.dayFirst = dayFirst
    }

    public func read(text: String) -> ReceiptReading {
        read(text.split(whereSeparator: \.isNewline).map { ReceiptRow(String($0)) })
    }

    public func read(_ rows: [ReceiptRow]) -> ReceiptReading {
        // "Fecha" on the receipt says more about its date order than the phone's region does.
        let isSpanish = rows.contains { Phrase($0.text).contains("FECHA") }
        let lines = rows.map { Line($0, dayFirst: dayFirst || isSpanish) }

        var reading = ReceiptReading()
        reading.store = StoreFinder.store(in: lines)
        reading.purchaseDay = purchaseDay(in: lines)
        reading.total = total(in: lines)
        reading.items = items(in: lines)
        reading.currency = currency(in: lines)
        reading.term = WarrantyFinder.term(in: lines.map(\.phrase))
        reading.serialNumber = serialNumber(in: lines)
        return reading
    }

    // MARK: Date

    private func purchaseDay(in lines: [Line]) -> CalendarDay? {
        var best: (day: CalendarDay, score: Int)?
        for (index, line) in lines.enumerated() {
            guard !line.dates.isEmpty, !line.phrase.containsAny(Words.otherDates) else { continue }
            // Some receipts print the label on the line above its date.
            let label = index > 0 && lines[index - 1].isLabel ? lines[index - 1].phrase : Phrase("")
            guard !label.containsAny(Words.otherDates) else { continue }

            var score = 0
            if line.phrase.containsAny(Words.purchaseDates) || label.containsAny(Words.purchaseDates) { score += 3 }
            if line.phrase.containsAny(Words.dates) || label.containsAny(Words.dates) { score += 2 }
            if line.text.contains(Self.clockTime) { score += 1 }

            for date in line.dates {
                // A purchase can't be in the future, which also settles many 03/04 questions.
                guard let day = date.readings.first(where: { $0 <= today && $0.year >= 1990 }) else { continue }
                if score > best?.score ?? -1 { best = (day, score) }
            }
        }
        return best?.day
    }

    // MARK: Money

    private func total(in lines: [Line]) -> Decimal? {
        var best: (value: Decimal, score: Int)?
        for (index, line) in lines.enumerated() {
            let score = Words.totalScore(line.phrase)
            guard score > 0 else { continue }
            var amount = line.amounts.last
            if amount == nil, index + 1 < lines.count, lines[index + 1].isOnlyAnAmount {
                amount = lines[index + 1].amounts.last
            }
            guard let value = amount?.value, value > 0 else { continue }
            if (score, value) > (best?.score ?? 0, best?.value ?? 0) { best = (value, score) }
        }
        return best?.value
    }

    private func currency(in lines: [Line]) -> String? {
        let codes = lines.flatMap(\.amounts).compactMap(\.currency)
        if let common = Dictionary(grouping: codes, by: \.self).max(by: { $0.value.count < $1.value.count }) {
            return common.key
        }
        // Often printed once, away from the prices: "TOTAL MXN" or "All prices in EUR".
        return ["USD", "EUR", "GBP", "MXN", "CAD"].first { code in lines.contains { $0.phrase.contains(code) } }
    }

    // MARK: Items

    private func items(in lines: [Line]) -> [ReceiptReading.Item] {
        var items: [ReceiptReading.Item] = []
        for (index, line) in lines.enumerated() {
            if line.phrase.containsAny(Words.endOfItems), !line.amounts.isEmpty {
                // Emailed receipts can open with a total, so only stop once something was found.
                if items.isEmpty { continue } else { break }
            }
            guard let price = line.itemPrice, !line.phrase.containsAny(Words.notItems) else { continue }

            var name = ProductName.clean(line.textBeforeAmounts)
            if name.letterCount < 3, index > 0 {
                // The product code and price can sit below the name.
                let above = lines[index - 1]
                guard above.amounts.isEmpty, above.dates.isEmpty, !above.phrase.containsAny(Words.notItems) else {
                    continue
                }
                name = ProductName.clean(above.text)
            }
            let item = ReceiptReading.Item(name: name, price: price)
            if name.letterCount >= 3, !items.contains(item) { items.append(item) }
        }
        return items.enumerated()
            .sorted { ($1.element.price, $0.offset) < ($0.element.price, $1.offset) }
            .prefix(8).map(\.element)
    }

    // MARK: Serial number

    private func serialNumber(in lines: [Line]) -> String? {
        for line in lines {
            guard let match = line.text.folded.firstMatch(of: Self.serial) else { continue }
            let value = String(match.output.1)
            if value.contains(where: \.isNumber) { return value }
        }
        return nil
    }

    private nonisolated(unsafe) static let clockTime = /\d{1,2}:\d{2}/
    private nonisolated(unsafe) static let serial =
        /(?:^|[^A-Z])(?:S\/N|SN|SERIAL(?:\s?(?:NUMBER|NUM|NO))?|IMEI|(?:NUMERO|NUM|NO|N)?\.?\s?(?:DE\s)?SERIE)[\s.:#]+([A-Z0-9][A-Z0-9\-]{5,})/
}

/// One row with its dates and prices already located.
struct Line {
    let text: String
    let height: Double
    let phrase: Phrase
    let dates: [PrintedDate]
    let amounts: [Amount]
    /// The text with dates blanked out, which `amounts` ranges refer to.
    private let datelessText: String

    init(_ row: ReceiptRow, dayFirst: Bool) {
        text = row.text
        height = row.height
        phrase = Phrase(row.text)
        dates = PrintedDate.all(in: row.text, dayFirst: dayFirst)
        var dateless = row.text
        for date in dates.reversed() { dateless.replaceSubrange(date.range, with: " ") }
        datelessText = dateless
        amounts = Amount.all(in: dateless)
    }

    var textBeforeAmounts: String {
        String(datelessText[..<(amounts.first?.range.lowerBound ?? datelessText.endIndex)])
    }

    /// The price, if this line looks like "NAME 129.99" with at most a tax code after it.
    var itemPrice: Decimal? {
        guard let last = amounts.last, last.value > 0,
            datelessText[last.range.upperBound...].filter({ !$0.isWhitespace }).count <= 3
        else { return nil }
        // "2 @ 99.00  198.00": one of them cost 99.00.
        return datelessText.contains("@") ? amounts[0].value : last.value
    }

    var isOnlyAnAmount: Bool {
        !amounts.isEmpty && textBeforeAmounts.letterCount == 0
    }

    /// A short line that names the value printed below it.
    var isLabel: Bool {
        dates.isEmpty && amounts.isEmpty && (1...4).contains(phrase.words.count)
            && (text.last == ":" || phrase.containsAny(["DATE", "FECHA", "BY", "UNTIL", "ON"]))
    }
}

enum ProductName {
    /// "1 027242923232 SONY WH1000XM5 BLK" becomes "Sony WH1000XM5 BLK".
    static func clean(_ raw: String) -> String {
        var words = raw.split(whereSeparator: \.isWhitespace)
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "#*<>|:;,._-=~$€£@")) }
            .filter { !$0.isEmpty }
        // Quantity in front: "1", "2x".
        if words.count > 1, words[0].count == 1, words[0].allSatisfy(\.isNumber) { words.removeFirst() }
        if words.count > 1, words[0].lowercased().wholeMatch(of: /\d{1,2}x|x\d{1,2}/) != nil { words.removeFirst() }
        // Product codes and barcodes, with the tax letter some stores print before them.
        func isCode(_ word: String) -> Bool { word.count >= 5 && word.allSatisfy(\.isNumber) }
        if words.count > 2, words[0].count == 1, isCode(words[1]) { words.removeFirst() }
        words.removeAll(where: isCode)
        // Tax letters and quantities left at the end.
        while let last = words.last, words.count > 1, last.count == 1 { words.removeLast() }
        return words.map { softenCapitals($0.repairingZeros(minimumLetters: 5)) }.joined(separator: " ")
    }

    /// Receipts shout. "DYSON" becomes "Dyson", but short words, model numbers
    /// and well-known initials stay as printed.
    static func softenCapitals(_ word: String) -> String {
        guard word.count > 3, word.allSatisfy({ $0.isLetter || $0 == "'" }), word == word.uppercased(),
            !["OLED", "QLED", "HDMI", "NVME", "WIFI", "IKEA", "ASUS"].contains(word)
        else { return word }
        return word.prefix(1) + word.dropFirst().lowercased()
    }
}

private enum Words {
    static let purchaseDates = [
        "PURCHASE DATE", "DATE OF PURCHASE", "PURCHASED", "ORDER DATE", "ORDER PLACED", "ORDERED", "SALE DATE",
        "TRANSACTION DATE", "INVOICE DATE", "RECEIPT DATE", "DATE PAID",
        "FECHA DE COMPRA", "FECHA COMPRA", "FECHA DE VENTA", "FECHA DE FACTURA", "FECHA FACTURA", "FECHA DE EMISION",
    ]
    static let dates = ["DATE", "FECHA"]
    /// Dates that aren't the day of purchase.
    static let otherDates = [
        "RETURN", "RETURNS", "RETURNED", "EXCHANGE", "EXPIRES", "EXPIRE", "EXPIRY", "EXPIRATION", "EXP", "VALID",
        "UNTIL", "THROUGH", "THRU", "DUE", "DELIVERY", "DELIVERED", "DELIVERS", "ARRIVING", "SHIPS", "SINCE", "BIRTH",
        "EFFECTIVE", "PROMO", "SURVEY",
        "DEVOLUCION", "DEVOLUCIONES", "CAMBIOS", "CADUCA", "CADUCIDAD", "VENCE", "VENCIMIENTO", "VIGENCIA", "VALIDO",
        "HASTA", "ENTREGA",
    ]

    static let endOfItems = [
        "SUBTOTAL", "SUB TOTAL", "TOTAL", "GRAND TOTAL", "AMOUNT DUE", "BALANCE DUE", "IMPORTE TOTAL",
    ]
    static let notItems = [
        "SUBTOTAL", "SUB TOTAL", "TOTAL", "TAX", "TAXES", "VAT", "GST", "HST", "PST", "IVA", "IEPS", "BASE",
        "DISCOUNT", "COUPON", "SAVINGS", "SAVED", "SAVE", "YOU SAVE", "REWARDS", "PROMO", "REG PRICE", "WAS", "REFUND",
        "CHANGE", "CASH", "VISA", "MASTERCARD", "AMEX", "DEBIT", "CREDIT", "GIFT CARD", "PAYMENT", "PAYPAL", "TENDER",
        "TENDERED", "BALANCE", "AMOUNT", "DEPOSIT", "SHIPPING", "DELIVERY", "HANDLING", "FEE", "TIP", "GRATUITY",
        "PROTECTION", "SQTRADE", "SQUARETRADE", "APPLECARE", "ASURION", "WARRANTY", "GUARANTEE", "INSTALLATION",
        "DESCUENTO", "CUPON", "AHORRO", "CAMBIO", "EFECTIVO", "TARJETA", "PAGO", "IMPORTE", "ENVIO", "PROPINA",
        "GARANTIA", "INSTALACION",
    ]

    /// How strongly a line looks like it holds the amount paid. 0 means not at all.
    static func totalScore(_ phrase: Phrase) -> Int {
        let misleading = [
            "SUBTOTAL", "SUB TOTAL", "SAVINGS", "SAVED", "DISCOUNT", "TOTAL TAX", "TAX TOTAL", "TOTAL ITEMS",
            "TOTAL NUMBER", "ITEMS SOLD", "BEFORE TAX", "POINTS", "REWARDS",
            "AHORRO", "DESCUENTO", "TOTAL IVA", "SIN IVA", "TOTAL ARTICULOS", "PUNTOS",
        ]
        if phrase.containsAny(misleading) { return 0 }
        if phrase.containsAny([
            "GRAND TOTAL", "ORDER TOTAL", "TOTAL DUE", "TOTAL PAID", "AMOUNT PAID", "TOTAL A PAGAR", "IMPORTE TOTAL",
        ]) {
            return 3
        }
        if phrase.contains("TOTAL") { return 2 }
        return phrase.containsAny(["AMOUNT DUE", "BALANCE DUE", "BALANCE", "IMPORTE"]) ? 1 : 0
    }
}
