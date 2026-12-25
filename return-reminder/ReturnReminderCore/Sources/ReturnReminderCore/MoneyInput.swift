import Foundation

public enum MoneyInput {
    /// Reads an amount typed by hand: "84", "84.5", "84,05", "$1,234.56" or "1.234,56".
    ///
    /// The last separator is the decimal point when one or two digits follow it.
    public static func parse(_ text: String) -> Decimal? {
        let kept = text.filter { $0.isASCII && $0.isNumber || $0 == "." || $0 == "," }
        guard kept.contains(where: \.isNumber) else { return nil }

        var whole = kept
        var cents = "0"
        if let separator = kept.lastIndex(where: { $0 == "." || $0 == "," }) {
            let tail = kept[kept.index(after: separator)...]
            if tail.count <= 2 {
                whole = String(kept[..<separator])
                cents = tail.isEmpty ? "0" : String(tail)
            }
        }
        let digits = whole.filter(\.isNumber)
        return Decimal(string: "\(digits.isEmpty ? "0" : digits).\(cents)", locale: Locale(identifier: "en_US_POSIX"))
    }
}
