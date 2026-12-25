import Foundation

extension String {
    /// Capital letters without accents: "Garantía" becomes "GARANTIA".
    var folded: String {
        folding(options: .diacriticInsensitive, locale: Locale(identifier: "en_US_POSIX")).uppercased()
    }

    var letterCount: Int { count(where: \.isLetter) }
}

/// Text reduced to plain words, so labels match whatever their case, accents or punctuation.
struct Phrase {
    let words: [String]
    private let text: String

    init(_ source: String) {
        words = source.folded.split { !$0.isLetter && !$0.isNumber }.map { Self.repairZeros(String($0)) }
        text = " " + words.joined(separator: " ") + " "
    }

    /// Matches whole words only, so "TAX" isn't found in "TAXI".
    func contains(_ phrase: String) -> Bool {
        text.contains(" \(phrase) ")
    }

    func containsAny(_ phrases: [String]) -> Bool {
        phrases.contains(where: contains)
    }

    /// Text recognition often reads a printed O as a zero, as in "T0TAL".
    private static func repairZeros(_ word: String) -> String {
        guard word.contains("0"), word.allSatisfy({ $0.isLetter || $0 == "0" }), word.letterCount >= 3 else {
            return word
        }
        return word.replacingOccurrences(of: "0", with: "O")
    }
}
