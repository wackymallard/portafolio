/// Reads the size out of text copied from a store's page,
/// like `84" W x 38" D x 34" H` or `Width: 213 cm Depth: 95 cm Height: 83 cm`.
public enum SizeParser {
    /// The sides that were found, in millimetres.
    public struct Sides: Equatable, Sendable {
        public var width: Double?
        public var depth: Double?
        public var height: Double?

        var count: Int { [width, depth, height].compactMap { $0 }.count }
    }

    /// - Parameter unit: used when the text doesn't say.
    /// - Returns: nil when fewer than two sides can be read, since a lone number could be anything.
    public static func sides(in text: String, unit: LengthUnit) -> Sides? {
        // Stores often repeat the size in the other unit in brackets.
        let withoutBrackets = sides(in: tokens(removingBrackets(text)), unit: unit)
        if withoutBrackets.count == 3 { return withoutBrackets }
        let everything = sides(in: tokens(text), unit: unit)
        let best = everything.count > withoutBrackets.count ? everything : withoutBrackets
        return best.count >= 2 ? best : nil
    }

    // MARK: Tokens

    private enum Side { case width, depth, height, length }

    private enum Token: Equatable {
        case number(Double)
        case millimeters(Double)
        case feet
        /// The × between two sides.
        case times
        case side(Side)
        /// A word for only part of the piece, like "seat" in "seat height".
        case part
    }

    private static let words: [String: Token] = {
        var words: [String: Token] = [:]
        func add(_ token: Token, _ list: String) {
            for word in list.split(separator: " ") { words[String(word)] = token }
        }
        add(.side(.width), "w width wide ancho anchura")
        add(.side(.depth), "d depth deep fondo profundidad profundo")
        add(.side(.height), "h height high tall alto altura")
        add(.side(.length), "l length long largo longitud")
        add(.part, "seat arm arms armrest leg legs back backrest cushion cushions clearance diagonal")
        add(.part, "asiento brazo brazos pata patas respaldo cojín cojines")
        add(.millimeters(25.4), "in inch inches pulgadas pulg")
        add(.millimeters(10), "cm centimeter centimeters centimetre centimetres centímetros")
        add(.millimeters(1), "mm millimeter millimeters millimetre millimetres milímetros")
        add(.millimeters(1000), "m meter meters metre metres metros")
        add(.feet, "ft foot feet pies")
        add(.times, "x by por")
        return words
    }()

    private static func removingBrackets(_ text: String) -> String {
        var depth = 0
        return String(text.filter { character in
            if "([".contains(character) { depth += 1 }
            defer { if ")]".contains(character) { depth = max(0, depth - 1) } }
            return depth == 0
        })
    }

    private static func tokens(_ text: String) -> [Token] {
        var tokens: [Token] = []
        var scanner = NumberScanner(text.lowercased())
        while let character = scanner.current {
            if let number = scanner.number() {
                tokens.append(.number(number))
            } else if character.isLetter {
                var word = ""
                while let letter = scanner.current, letter.isLetter {
                    word.append(letter)
                    scanner.advance()
                }
                tokens += self.tokens(for: word)
            } else if "\"″”“".contains(character) {
                tokens.append(.millimeters(25.4))
                scanner.advance()
            } else if "'′’‘".contains(character) {
                scanner.advance()
                // Two single quotes in a row are often typed for inches.
                if let next = scanner.current, "'′’‘".contains(next) {
                    scanner.advance()
                    tokens.append(.millimeters(25.4))
                } else {
                    tokens.append(.feet)
                }
            } else {
                if "×*".contains(character) { tokens.append(.times) }
                scanner.advance()
            }
        }
        return tokens
    }

    /// Looks a word up, allowing for a times sign stuck to it as in `84"Wx38"D`.
    private static func tokens(for word: String) -> [Token] {
        if let token = words[word] { return [token] }
        if word.hasSuffix("x"), let token = words[String(word.dropLast())] { return [token, .times] }
        if word.hasPrefix("x"), let token = words[String(word.dropFirst())] { return [.times, token] }
        return []
    }

    // MARK: Putting tokens together

    private struct Measurement {
        var value: Double
        var unit: Double?
        /// Whether a × joins it to the number before.
        var isJoined: Bool
        var labelsBefore: [Token]
        var labelsAfter: [Token] = []

        /// The side named in front, as in "Width: 84". Nothing for "Seat height: 18".
        var sideBefore: Side? {
            labelsBefore.contains(.part) ? nil : Self.side(in: labelsBefore)
        }

        /// The side named behind, as in "84 W". Words after "seat" belong to the next number,
        /// and a "seat" right in front of this one means it isn't about the whole piece.
        var sideAfter: Side? {
            labelsBefore.last == .part ? nil : Self.side(in: Array(labelsAfter.prefix { $0 != .part }))
        }

        private static func side(in labels: [Token]) -> Side? {
            for case .side(let side) in labels { return side }
            return nil
        }
    }

    private static func sides(in tokens: [Token], unit: LengthUnit) -> Sides {
        var measurements = self.measurements(in: tokens)

        // "213 x 95 x 83 cm" gives the unit once, for all of them.
        var known = measurements.last { $0.unit != nil }?.unit ?? unit.millimeters
        for index in measurements.indices.reversed() {
            known = measurements[index].unit ?? known
            measurements[index].value *= known
        }
        measurements.removeAll { !(10...10_000).contains($0.value) }

        // Labels go in front of every number or behind every number. Whichever way makes
        // sense of more of them is the right one. If both do, go by how the text starts.
        let before = labeled(measurements, by: \.sideBefore)
        let after = labeled(measurements, by: \.sideAfter)
        let startsWithLabel = measurements.first?.labelsBefore.isEmpty == false
        let best = (before.count, startsWithLabel ? 1 : 0) > (after.count, 0) ? before : after
        return best.count >= 2 ? best : unlabeled(measurements)
    }

    private static func labeled(_ measurements: [Measurement], by label: (Measurement) -> Side?) -> Sides {
        var found: [Side: Double] = [:]
        for measurement in measurements {
            // The first mention is the overall size. Details come later.
            if let side = label(measurement), found[side] == nil {
                found[side] = measurement.value
            }
        }
        if let length = found[.length] {
            // The length runs along the wall, so a width given next to it is what sticks out.
            return Sides(width: length, depth: found[.depth] ?? found[.width], height: found[.height])
        }
        return Sides(width: found[.width], depth: found[.depth], height: found[.height])
    }

    /// "84 x 38 x 34" with nothing to say which is which. Width, depth, height is the usual order.
    private static func unlabeled(_ measurements: [Measurement]) -> Sides {
        for start in measurements.indices {
            let joined = measurements[(start + 1)...].prefix { $0.isJoined }
            // More than three in a row isn't a size.
            if joined.count == 1 || joined.count == 2 {
                return Sides(
                    width: measurements[start].value,
                    depth: joined.first?.value,
                    height: joined.count == 2 ? joined.last?.value : nil
                )
            }
        }
        return Sides()
    }

    private static func measurements(in tokens: [Token]) -> [Measurement] {
        var measurements: [Measurement] = []
        var labels: [Token] = []
        var feet: Double?
        var isJoined = false

        for token in tokens {
            let last = measurements.count - 1
            switch token {
            case .number(let number):
                if let feetSoFar = feet {
                    // The inches in 6' 8"
                    measurements[last].value = feetSoFar * 12 + number
                } else {
                    if last >= 0 { measurements[last].labelsAfter = labels }
                    measurements.append(Measurement(value: number, isJoined: isJoined, labelsBefore: labels))
                    labels = []
                }
                feet = nil
                isJoined = false
            case .millimeters(let unit):
                if last >= 0, labels.isEmpty, measurements[last].unit == nil {
                    measurements[last].unit = unit
                }
            case .feet:
                if last >= 0, labels.isEmpty, measurements[last].unit == nil {
                    feet = measurements[last].value
                    measurements[last].value *= 12
                    measurements[last].unit = 25.4
                }
            case .times:
                isJoined = true
                feet = nil
            case .side, .part:
                labels.append(token)
                feet = nil
            }
        }
        if !measurements.isEmpty { measurements[measurements.count - 1].labelsAfter = labels }
        return measurements
    }
}
