import Foundation

/// What could be read from a receipt. Anything that wasn't found is nil rather than guessed.
public struct ParsedReceipt: Equatable, Sendable {
    public var merchant: String?
    public var purchaseDay: CalendarDay?
    /// True when the date could be read as day/month or month/day, and both are plausible.
    public var purchaseDayIsAmbiguous = false
    public var total: Decimal?
    public var currencyCode: String?
    /// A "return by" date printed on the receipt.
    public var printedDeadline: CalendarDay?
    /// Return windows printed on the receipt, in days, shortest first.
    public var printedWindows: [Int] = []
    /// The receipt says nothing on it can be returned.
    public var allSalesFinal = false

    public init() {}
}

/// Reads the merchant, date, total and return policy from recognized receipt text.
/// Understands receipts printed in English and Spanish.
public struct ReceiptParser: Sendable {
    public let today: CalendarDay
    /// How to read 03/04/2027 when nothing else settles it: true for 3 April.
    public let dayFirst: Bool

    public init(today: CalendarDay, dayFirst: Bool) {
        self.today = today
        self.dayFirst = dayFirst
    }

    /// - Parameter rows: The printed lines of the receipt, top to bottom.
    public func parse(_ rows: [String]) -> ParsedReceipt {
        let rows = rows.filter { !$0.allSatisfy(\.isWhitespace) }
        let folded = rows.map(\.foldedForMatching)
        var receipt = ParsedReceipt()

        receipt.merchant = merchant(rows: rows, folded: folded)
        if let purchase = purchaseDate(folded) {
            receipt.purchaseDay = purchase.day
            receipt.purchaseDayIsAmbiguous = isAmbiguous(purchase)
        }
        receipt.total = total(folded)
        receipt.currencyCode = currency(rows)
        receipt.printedDeadline = printedDeadline(folded, purchase: receipt.purchaseDay)
        receipt.printedWindows = printedWindows(folded)
        receipt.allSalesFinal = folded.joined(separator: " ").contains(
            #/all sales (?:are )?final|no (?:refunds?|returns?|exchanges?) or (?:refunds?|returns?|exchanges?)|no se aceptan (?:cambios|devoluciones)/#
        )
        return receipt
    }

    // MARK: Merchant

    private func merchant(rows: [String], folded: [String]) -> String? {
        let header = folded.prefix(6)
        if let store = header.lazy.compactMap(StorePolicy.match).first { return store.name }

        let noise = #/\b(?:welcome|receipt|invoice|customer|copy|thank|tel|phone|store|cashier|register|order|date|time|street|st|ave|avenue|road|rd|blvd|suite|bienvenid[oa]s?|recibo|ticket|factura|cliente|gracias|telefono|fecha|calle|avenida|av|rfc|nif|cif)\b|www\.|\.com|https?:/#
        for (row, line) in zip(rows, header) {
            let letters = line.filter(\.isLetter).count
            guard letters >= 3, letters * 2 > line.count,
                  line.first?.isNumber != true,
                  !line.contains(noise)
            else { continue }
            return row.trimmingCharacters(in: .whitespaces).readableCase
        }
        return nil
    }

    // MARK: Purchase date

    private func purchaseDate(_ rows: [String]) -> DateScanner.Match? {
        let scanner = DateScanner(dayFirst: dayFirst)
        let range = today.adding(days: -3 * 365)...today
        let unrelated = #/return|refund|exchange|devol|reembols|expir|\bexp\b|valid|vence|since|desde|coupon|offer|survey|until|through|before|hasta/#

        let candidates = rows
            .filter { !$0.contains(unrelated) }
            .compactMap { row in scanner.matches(in: row, within: range).first.map { (row, $0) } }
        let labeled = candidates.first { $0.0.contains(#/\b(?:date|fecha)\b/#) }
        return (labeled ?? candidates.first)?.1
    }

    /// People scan receipts soon after buying. When the usual reading is recent and the other one is
    /// months old, the usual one is right, and a warning would only be noise.
    private func isAmbiguous(_ date: DateScanner.Match) -> Bool {
        guard let other = date.otherReading else { return false }
        let recent = today.adding(days: -60)
        return date.day < recent || other >= recent
    }

    // MARK: Total

    private func total(_ rows: [String]) -> Decimal? {
        let notTheTotal = #/sub ?-?total|total (?:tax|savings|saved|items?|discount|number|qty|de articulos|articulos|descuento|ahorro|iva)|(?:tax|iva|savings|discount|ahorro) total|you saved|ahorr/#
        let strong = #/grand total|total due|amount due|balance due|order total|total a pagar|importe total|total sale/#
        let plain = #/\btotal\b/#

        func amount(labeled label: Regex<Substring>) -> Decimal? {
            for (index, row) in rows.enumerated() where row.contains(label) && !row.contains(notTheTotal) {
                if let amount = Self.amounts(in: row).last { return amount }
                // The amount can wrap onto a line of its own.
                if index + 1 < rows.count, !rows[index + 1].contains(#/[a-z]{3,}/#),
                   let amount = Self.amounts(in: rows[index + 1]).last { return amount }
            }
            return nil
        }
        return amount(labeled: strong) ?? amount(labeled: plain)
    }

    /// Reads money amounts with two decimals, in either 1,234.56 or 1.234,56 style.
    static func amounts(in row: String) -> [Decimal] {
        row.matches(of: #/(?:^|[^\d.,])((?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{2})(?![\d%])/#).compactMap { match in
            let digits = match.1.filter(\.isNumber)
            return Decimal(string: "\(digits.dropLast(2)).\(digits.suffix(2))", locale: Locale(identifier: "en_US_POSIX"))
        }
    }

    private func currency(_ rows: [String]) -> String? {
        let text = rows.joined(separator: " ")
        if text.contains("€") || text.contains(#/\bEUR\b/#) { return "EUR" }
        if text.contains("£") || text.contains(#/\bGBP\b/#) { return "GBP" }
        if text.contains(#/\bMXN\b/#) { return "MXN" }
        if text.contains(#/\bUSD\b/#) { return "USD" }
        // A bare $ is used by many currencies, so leave that to the device's region.
        return nil
    }

    // MARK: Return policy

    private func printedDeadline(_ rows: [String], purchase: CalendarDay?) -> CalendarDay? {
        let scanner = DateScanner(dayFirst: dayFirst)
        let earliest = purchase ?? today.adding(days: -365)
        let range = earliest...earliest.adding(days: 2 * 365)
        let phrase = #/return(?:s|ed|able)?\b.{0,40}\b(?:by|until|till|through|thru|before)\b|(?:last day|deadline)\b.{0,20}\breturn|return (?:deadline|end date|expires)|return (?:window|period|policy)\b.{0,20}\b(?:closes|ends|expires)|(?:devol\w*|cambi\w*)\b.{0,40}\b(?:hasta|antes del?)\b|fecha limite/#
        // Some stores print a small table headed "POLICY EXPIRES ON", with one line per policy.
        let table = #/policy expires/#

        for (index, row) in rows.enumerated() {
            let following = rows.dropFirst(index + 1)
            if let match = row.firstMatch(of: phrase) {
                let rest = String(row[match.range.lowerBound...])
                if let day = scanner.matches(in: rest, within: range).first?.day { return day }
                if let next = following.first,
                   let day = scanner.matches(in: next, within: range).first?.day { return day }
            } else if row.contains(table) {
                let days = ([row] + following.prefix(3)).flatMap { scanner.matches(in: $0, within: range).map(\.day) }
                if let day = days.min() { return day }
            }
        }
        return nil
    }

    /// Finds "within 30 days" style windows, skipping day counts that are about something else,
    /// such as a warranty or a survey.
    private func printedWindows(_ rows: [String]) -> [Int] {
        let text = rows.joined(separator: " ")
        let returnWords = #/return|refund|exchange|devol|reembols|cambio/#
        let otherWords = #/warrant|garanti|survey|encuesta|process|appear|posted|reward|points|puntos|coupon|cupon|next visit|proxima|feedback|payment|financ/#

        var windows: Set<Int> = []
        for match in text.matches(of: #/\b(\d{1,3})\)?[\s\-]*(?:calendar |natural |consecutive )?(?:days?|dias?)\b/#) {
            guard let days = Int(match.1), (1...730).contains(days) else { continue }
            let before = String(text[..<match.range.lowerBound].suffix(90))
            let after = String(text[match.range.upperBound...].prefix(70))
            // Look inside the sentence first, then at the text around it.
            let sentence = (
                before: before.lastIndex(where: Self.endsSentence).map { String(before[$0...]) } ?? before,
                after: String(after.prefix { !Self.endsSentence($0) })
            )
            for (before, after) in [sentence, (before, after)] {
                guard let toReturn = Self.distance(to: returnWords, before: before, after: after) else { continue }
                let toOther = Self.distance(to: otherWords, before: before, after: after) ?? .max
                if toReturn <= toOther { windows.insert(days) }
                break
            }
        }
        return windows.sorted()
    }

    private static func endsSentence(_ character: Character) -> Bool { ".!?".contains(character) }

    /// Characters between a day count and the closest mention of `words` on either side of it.
    private static func distance(to words: Regex<Substring>, before: String, after: String) -> Int? {
        let left = before.matches(of: words).last.map { before.distance(from: $0.range.upperBound, to: before.endIndex) }
        let right = after.firstMatch(of: words).map { after.distance(from: after.startIndex, to: $0.range.lowerBound) }
        return [left, right].compactMap { $0 }.min()
    }
}

private extension String {
    /// Turns "JOE'S HARDWARE" into "Joe's Hardware"; leaves mixed-case names alone.
    var readableCase: String {
        guard self == uppercased() else { return self }
        return split(separator: " ")
            // Abbreviations such as "S.A." stay as they are.
            .map { $0.contains(".") ? $0 : $0.prefix(1) + $0.dropFirst().lowercased() }
            .joined(separator: " ")
    }
}
