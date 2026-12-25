import Foundation

public enum LengthUnit: String, Codable, CaseIterable, Sendable {
    case inches, centimeters

    public var millimeters: Double {
        switch self {
        case .inches: 25.4
        case .centimeters: 10
        }
    }

    public var symbol: String {
        switch self {
        case .inches: "in"
        case .centimeters: "cm"
        }
    }
}

// MARK: - Writing lengths

extension LengthUnit {
    /// A measurement without its unit, like "35½" or "90.2".
    /// Inches off the ruler marks are shown as decimals so nothing is quietly rounded.
    public func number(_ length: Double) -> String {
        let value = length / millimeters
        if self == .inches {
            let sixteenths = (value * 16).rounded()
            if abs(value * 16 - sixteenths) < 0.02 {
                return Self.fraction(sixteenths: Int(sixteenths))
            }
        }
        return Self.decimal(value, places: self == .inches ? 2 : 1)
    }

    /// A measurement with its unit, like "35½ in".
    public func text(_ length: Double) -> String {
        "\(number(length)) \(symbol)"
    }

    public func text(_ size: Dimensions) -> String {
        "\(number(size.width)) × \(number(size.depth)) × \(number(size.height)) \(symbol)"
    }

    /// Room left over, rounded down so it never promises more than there is.
    public func spare(_ length: Double) -> String {
        rounded(length, .down)
    }

    /// How much is missing, rounded up for the same reason.
    public func missing(_ length: Double) -> String {
        rounded(length, .up)
    }

    /// To the nearest eighth of an inch or half a centimetre, about what a tape measure can tell.
    private func rounded(_ length: Double, _ rule: FloatingPointRoundingRule) -> String {
        let steps: Double = self == .inches ? 8 : 2
        // Keeps a hair of conversion noise from tipping the value into the next step.
        let nudge = rule == .down ? 1e-6 : -1e-6
        let count = (length / millimeters * steps + nudge).rounded(rule)
        return text(count / steps * millimeters)
    }

    private static func fraction(sixteenths: Int) -> String {
        let (whole, rest) = sixteenths.quotientAndRemainder(dividingBy: 16)
        guard rest != 0 else { return "\(whole)" }
        let part: String
        if rest.isMultiple(of: 2) {
            part = String(Fractions.eighths[rest / 2 - 1])
        } else {
            part = "\(whole == 0 ? "" : " ")\(rest)/16"
        }
        return (whole == 0 ? "" : "\(whole)") + part
    }

    private static func decimal(_ value: Double, places: Int) -> String {
        value.formatted(.number.grouping(.never).precision(.fractionLength(0...places)))
    }
}

// MARK: - Reading lengths

extension LengthUnit {
    /// Reads a number typed in this unit: "35", "35.5", "35,5", "35½" or "35 1/2".
    /// Nil unless it's a length something could really have.
    public func length(from text: String) -> Double? {
        var scanner = NumberScanner(text)
        scanner.skipSpaces()
        guard let value = scanner.number() else { return nil }
        scanner.skipSpaces()
        guard scanner.isAtEnd else { return nil }
        let length = value * millimeters
        return (0.1...50_000).contains(length) ? length : nil
    }

    /// The text with its fraction replaced, so tapping ½ after "84" or "84¼" gives "84½".
    public static func settingFraction(_ fraction: Character, in text: String) -> String {
        String(text.prefix(while: { $0.isASCII && $0.isNumber })) + String(fraction)
    }
}

public enum Fractions {
    /// The marks on a tape measure, from ⅛ to ⅞.
    public static let eighths: [Character] = ["⅛", "¼", "⅜", "½", "⅝", "¾", "⅞"]

    static let values: [Character: Double] = {
        var values: [Character: Double] = ["⅓": 1.0 / 3, "⅔": 2.0 / 3]
        for (index, character) in eighths.enumerated() {
            values[character] = Double(index + 1) / 8
        }
        return values
    }()
}

/// Reads numbers the way people write lengths.
struct NumberScanner {
    private let characters: [Character]
    private(set) var position = 0

    init(_ text: String) {
        characters = Array(text)
    }

    var isAtEnd: Bool { position >= characters.count }
    var current: Character? { isAtEnd ? nil : characters[position] }

    mutating func advance() { position += 1 }

    mutating func skipSpaces() {
        while let current, current.isWhitespace { advance() }
    }

    mutating func number() -> Double? {
        let start = position
        if let fraction = fraction() { return fraction }
        guard var value = digits() else {
            position = start
            return nil
        }
        if let current, ".,".contains(current) {
            let separator = position
            advance()
            let digitsStart = position
            if let part = digits() {
                let count = position - digitsStart
                // "1,200" is a thousand, not one point two.
                value = characters[separator] == "," && count == 3
                    ? value * 1000 + part
                    : value + part / pow(10, Double(count))
            } else if !isAtEnd {
                // A full stop after a number, not a decimal point.
                position = separator
            }
            return value
        }
        let end = position
        while let current, current.isWhitespace || current == "-" { advance() }
        if let fraction = fraction() { return value + fraction }
        position = end
        return value
    }

    /// "½" or "1/2"
    private mutating func fraction() -> Double? {
        if let current, let value = Fractions.values[current] {
            advance()
            return value
        }
        let start = position
        if let top = digits(), current == "/" {
            advance()
            if let bottom = digits(), bottom > top { return top / bottom }
        }
        position = start
        return nil
    }

    private mutating func digits() -> Double? {
        var value: Double?
        while let current, current.isASCII, let digit = current.wholeNumberValue {
            value = (value ?? 0) * 10 + Double(digit)
            advance()
        }
        return value
    }
}
