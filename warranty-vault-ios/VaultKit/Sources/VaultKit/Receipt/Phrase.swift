import Foundation

extension String {
    /// Capital letters without accents: "Garantía" becomes "GARANTIA".
    var folded: String {
        folding(options: .diacriticInsensitive, locale: Locale(identifier: "en_US_POSIX")).uppercased()
    }

    var letterCount: Int { count(where: \.isLetter) }

    /// Text recognition often reads a printed O as a zero, as in "T0TAL". Words that are
    /// mostly letters are repaired, while model numbers with other digits stay as they are.
    func repairingZeros(minimumLetters: Int) -> String {
        guard contains("0"), allSatisfy({ $0.isLetter || $0 == "0" }), letterCount >= minimumLetters else {
            return self
        }
        return replacingOccurrences(of: "0", with: "O")
    }
}

/// Text reduced to plain words, so labels match whatever their case, accents or punctuation.
struct Phrase {
    let words: [String]
    private let text: String

    init(_ source: String) {
        words = source.folded.split { !$0.isLetter && !$0.isNumber }
            .map { String($0).repairingZeros(minimumLetters: 3) }
        text = " " + words.joined(separator: " ") + " "
    }

    /// Matches whole words only, so "TAX" isn't found in "TAXI".
    func contains(_ phrase: String) -> Bool {
        text.contains(" \(phrase) ")
    }

    func containsAny(_ phrases: [String]) -> Bool {
        phrases.contains(where: contains)
    }
}
