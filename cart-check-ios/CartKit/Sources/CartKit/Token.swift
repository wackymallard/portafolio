import Foundation

/// A word or a piece of punctuation that matters.
struct Token: Equatable, Sendable {
    enum Kind: Sendable {
        case word, emoji
        /// What's inside parentheses.
        case note
        case comma, colon, dash
        case stop
    }

    let kind: Kind
    /// As it was typed.
    let text: String
    /// Lowercase, without accents or apostrophes, for comparing.
    let key: String
    /// Set for words like the "and" in "mac and cheese", which mean something else on their own.
    var isInsideName = false

    init(_ kind: Kind, _ text: String) {
        self.kind = kind
        self.text = text
        key = kind == .word ? Self.fold(text) : text
    }

    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .lowercased()
            .filter { $0 != "'" && $0 != "’" && $0 != "‘" }
    }

    static func words(in text: String) -> [Token] { all(in: text).filter { $0.kind == .word } }

    static func all(in text: String) -> [Token] {
        var scanner = Scanner(characters: Array(text))
        return scanner.scan()
    }

    private struct Scanner {
        let characters: [Character]
        var position = 0
        var word = ""
        var tokens: [Token] = []

        func character(at index: Int) -> Character? {
            characters.indices.contains(index) ? characters[index] : nil
        }

        mutating func scan() -> [Token] {
            while let character = character(at: position) {
                take(character)
                position += 1
            }
            endWord()
            return tokens
        }

        mutating func endWord() {
            if word.contains(where: { $0.isLetter || $0.isNumber }) { tokens.append(Token(.word, word)) }
            word = ""
        }

        mutating func add(_ kind: Kind, _ text: String) {
            endWord()
            tokens.append(Token(kind, text))
        }

        mutating func take(_ character: Character) {
            let previous = self.character(at: position - 1)
            let next = self.character(at: position + 1)
            let isBetweenDigits = previous?.isNumber == true && next?.isNumber == true
            let isInsideWord = !word.isEmpty && (next?.isLetter == true || next?.isNumber == true)

            if character.isLetter || character.isNumber {
                word.append(character)
                return
            }
            switch character {
            case "×": word.append("x")
            case "%": word.append(character)
            case "'", "’", "‘":
                if isInsideWord { word.append(character) }
            case "$", "#":
                endWord()
                word.append(character)
            case "-", "–", "—":
                if isInsideWord, character == "-" || isBetweenDigits {
                    word.append("-")
                } else if previous?.isWhitespace != false || character != "-" {
                    add(.dash, "-")
                } else {
                    endWord()
                }
            case "&", "+":
                // "M&Ms" is one word, "salt & pepper" isn't.
                if isInsideWord, character == "&" { word.append("&") } else { add(.comma, String(character)) }
            case "/":
                if isBetweenDigits { word.append("/") } else { add(.comma, "/") }
            case ",":
                // A comma decimal, as in "1,5 kg".
                if isBetweenDigits { word.append(".") } else { add(.comma, ",") }
            case ";", "|", "•", "·": add(.comma, String(character))
            case ":":
                if isBetweenDigits { word.append(":") } else { add(.colon, ":") }
            case ".":
                if isBetweenDigits { word.append(".") } else if !endsAbbreviation() { add(.stop, ".") } else { endWord() }
            case "!", "?", "…", "¡", "¿": add(.stop, String(character))
            case "(": takeNote()
            default:
                endWord()
                if character.isPictograph { tokens.append(Token(.emoji, String(character))) }
            }
        }

        /// "Dr. Pepper" and "2 lbs. beef" keep going, "2 lbs. Thanks" doesn't.
        func endsAbbreviation() -> Bool {
            let key = Token.fold(word)
            if ["dr", "mr", "mrs", "st"].contains(key) { return true }
            guard key.count <= 5, Unit.isAbbreviation(key.filter(\.isLetter)) else { return false }
            let next = characters.dropFirst(position + 1).first { !$0.isWhitespace }
            return next?.isUppercase == false
        }

        mutating func takeNote() {
            endWord()
            guard let end = characters[position...].firstIndex(of: ")") else { return }
            let note = String(characters[(position + 1)..<end]).trimmingCharacters(in: .whitespaces)
            if !note.isEmpty { tokens.append(Token(.note, note)) }
            position = end
        }
    }
}

extension Character {
    fileprivate var isPictograph: Bool {
        guard let first = unicodeScalars.first else { return false }
        return first.value > 0x2100 && first.properties.isEmoji
    }
}

/// Finds known phrases in a run of words, longest first.
struct PhraseTable<Value: Sendable>: Sendable {
    private var entries: [String: [(words: [String], value: Value)]] = [:]

    /// Each value comes with its phrases, separated by commas.
    init(_ groups: [(Value, String)]) {
        for (value, phrases) in groups {
            for phrase in phrases.split(whereSeparator: { $0 == "," || $0.isNewline }) {
                let words = phrase.split(separator: " ").map { Token.fold(String($0)) }
                guard let first = words.first else { continue }
                entries[first, default: []].append((words, value))
            }
        }
        for first in entries.keys { entries[first]?.sort { $0.words.count > $1.words.count } }
    }

    func match(_ tokens: ArraySlice<Token>) -> (value: Value, count: Int)? {
        guard let first = tokens.first, first.kind == .word, let candidates = entries[first.key] else { return nil }
        for (words, value) in candidates
        where tokens.count >= words.count && zip(tokens, words).allSatisfy({ $0.kind == .word && $0.key == $1 }) {
            return (value, words.count)
        }
        return nil
    }
}
