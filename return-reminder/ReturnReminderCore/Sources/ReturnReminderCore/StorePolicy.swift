import Foundation

/// The usual return window for a well-known store.
///
/// These are a starting point for receipts that don't print a policy. Stores change their windows
/// and make exceptions by category, so where a store has several windows this uses a shorter one
/// and says so in `caveat`. Last reviewed December 2026, for stores in the US.
public struct StorePolicy: Hashable, Sendable {
    public let name: String
    public let days: Int
    public let caveat: String?

    let aliases: [String]
    /// True for names that are also everyday words, which only count at the start of a line.
    let mustLeadLine: Bool

    init(_ name: String, days: Int, aliases: [String], mustLeadLine: Bool = false, caveat: String? = nil) {
        self.name = name
        self.days = days
        self.aliases = aliases
        self.mustLeadLine = mustLeadLine
        self.caveat = caveat
    }

    public static let all: [StorePolicy] = [
        StorePolicy("Amazon", days: 30, aliases: ["amazon", "amazon.com"]),
        StorePolicy("Apple", days: 14, aliases: ["apple", "apple store"], mustLeadLine: true),
        StorePolicy("Best Buy", days: 15, aliases: ["best buy", "bestbuy"]),
        StorePolicy("Costco", days: 90, aliases: ["costco", "costco wholesale"],
                    caveat: "Costco's 90 days applies to electronics. Most other items have no deadline."),
        StorePolicy("H&M", days: 30, aliases: ["h&m"]),
        StorePolicy("Home Depot", days: 90, aliases: ["home depot"],
                    caveat: "Some Home Depot items have a shorter window."),
        StorePolicy("IKEA", days: 180, aliases: ["ikea"],
                    caveat: "IKEA's 180 days applies to opened items. Unopened items get 365."),
        StorePolicy("Macy's", days: 30, aliases: ["macy's", "macys"]),
        StorePolicy("Sephora", days: 30, aliases: ["sephora"]),
        StorePolicy("Target", days: 90, aliases: ["target"], mustLeadLine: true,
                    caveat: "Electronics at Target usually have a shorter window."),
        StorePolicy("Walmart", days: 90, aliases: ["walmart", "wal-mart", "wal*mart"],
                    caveat: "Electronics at Walmart usually have a 30-day window."),
        StorePolicy("Zara", days: 30, aliases: ["zara"])
    ]

    /// Finds the store named in a merchant name or a receipt line.
    public static func match(_ text: String) -> StorePolicy? {
        let line = text.foldedForMatching
            .replacingOccurrences(of: " & ", with: "&")
            .replacingOccurrences(of: "\u{2019}", with: "'")
        return all.first { policy in
            policy.aliases.contains { line.containsPhrase($0, atStart: policy.mustLeadLine) }
        }
    }
}

extension String {
    /// Lowercased, without accents, and with runs of whitespace collapsed.
    var foldedForMatching: String {
        folding(options: [.diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .lowercased()
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
    }

    /// Whether `phrase` appears as whole words, optionally only at the start.
    func containsPhrase(_ phrase: String, atStart: Bool = false) -> Bool {
        var searchStart = startIndex
        while let found = range(of: phrase, range: searchStart..<endIndex) {
            if atStart && found.lowerBound != startIndex { return false }
            let clearBefore = found.lowerBound == startIndex || !self[index(before: found.lowerBound)].isLetterOrNumber
            let clearAfter = found.upperBound == endIndex || !self[found.upperBound].isLetterOrNumber
            if clearBefore && clearAfter { return true }
            searchStart = index(after: found.lowerBound)
        }
        return false
    }
}

private extension Character {
    var isLetterOrNumber: Bool { isLetter || isNumber }
}
