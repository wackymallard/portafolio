import Foundation

/// A price printed on a receipt.
struct Amount {
    let value: Decimal
    /// An ISO code such as "EUR". Nil when nothing was printed, or only a "$",
    /// which many countries use.
    let currency: String?
    let range: Range<String.Index>
}

public enum Price {
    /// Reads what someone types into a price field: "1299", "1,299.00" or "1.299,00".
    public static func parse(_ typed: String) -> Decimal? {
        let kept = typed.filter { $0.isNumber || $0 == "." || $0 == "," }
        guard kept.contains(where: \.isNumber) else { return nil }
        // A single separator with one or two digits after it marks the cents.
        if let separator = kept.lastIndex(where: { !$0.isNumber }) {
            let cents = kept[kept.index(after: separator)...]
            if (1...2).contains(cents.count) {
                return Amount.decimal(whole: String(kept[..<separator]), cents: String(cents))
            }
        }
        return Amount.decimal(whole: kept, cents: "")
    }
}

extension Amount {
    /// All prices in a line, left to right. Pass text whose dates have been blanked out:
    /// "01.15.26" would otherwise look like a price.
    static func all(in text: String) -> [Amount] {
        let cents = text.matches(of: withCents).map { match in
            let (_, sign, before, innerSign, whole, cents, after, endSign) = match.output
            let isNegative = !(sign ?? "").isEmpty || !(innerSign ?? "").isEmpty || !(endSign ?? "").isEmpty
            return make(
                whole: whole, cents: cents, symbol: before ?? after, isNegative: isNegative, range: match.range)
        }
        if !cents.isEmpty { return cents.compactMap { $0 } }
        // "$1,299" has no cents, so only trust it next to a currency symbol.
        return text.matches(of: symbolThenWhole).compactMap {
            make(whole: $0.output.2, cents: "", symbol: $0.output.1, isNegative: false, range: $0.range)
        } + text.matches(of: wholeThenEuro).compactMap {
            make(whole: $0.output.1, cents: "", symbol: $0.output.2, isNegative: false, range: $0.range)
        }
    }

    private static func make(
        whole: Substring, cents: Substring, symbol: Substring?, isNegative: Bool, range: Range<String.Index>
    ) -> Amount? {
        guard let value = decimal(whole: String(whole), cents: String(cents)) else { return nil }
        return Amount(value: isNegative ? -value : value, currency: symbol.flatMap(code(for:)), range: range)
    }

    fileprivate static func decimal(whole: String, cents: String) -> Decimal? {
        let digits = whole.filter(\.isNumber)
        return Decimal(string: "\(digits.isEmpty ? "0" : digits).\(cents.isEmpty ? "0" : cents)",
                       locale: Locale(identifier: "en_US_POSIX"))
    }

    private static func code(for symbol: Substring) -> String? {
        switch symbol {
        case "€", "EUR": "EUR"
        case "£", "GBP": "GBP"
        case "US$", "USD": "USD"
        case "MX$", "MXN": "MXN"
        case "CA$", "CAD": "CAD"
        default: nil
        }
    }

    // Swift can't yet prove a regex is safe to share between threads. These hold no state.
    private nonisolated(unsafe) static let withCents =
        /(?:^|[^\d.,\w\-])(-)?\s?(US\$|MX\$|CA\$|\$|€|£|USD|EUR|GBP|MXN|CAD)?\s?(-)?(\d{1,3}(?:[.,']\d{3})+|\d{1,7})\s?[.,]\s?(\d{2})(?!\d|\s?%|[.,]\d)(?:\s?(€|£|USD|EUR|GBP|MXN|CAD))?(-)?/
    private nonisolated(unsafe) static let symbolThenWhole =
        /(US\$|MX\$|CA\$|\$|€|£)\s?(\d{1,3}(?:[.,]\d{3})+|\d{1,7})(?!\d|[.,]\s?\d)/
    private nonisolated(unsafe) static let wholeThenEuro =
        /(?:^|\s)(\d{1,3}(?:[.,]\d{3})+|\d{1,7})\s?(€)/
}
