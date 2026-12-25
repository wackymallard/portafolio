/// How a check came out, worst first so that `min()` gives the overall answer.
public enum Fit: Int, Comparable, Sendable {
    case wontFit, tight, fits

    /// Room below this is called tight. Hands, door hinges and a slightly wrong
    /// tape reading use up about 2 inches.
    public static let comfortableRoom = 50.0

    /// - Parameter room: what's left over in the tightest direction, negative when the piece is too big.
    public init(room: Double) {
        if room < 0 {
            self = .wontFit
        } else if room < Self.comfortableRoom {
            self = .tight
        } else {
            self = .fits
        }
    }

    public static func < (a: Fit, b: Fit) -> Bool { a.rawValue < b.rawValue }
}

/// Clears the noise that converting inches leaves behind, so a 32 in piece and a
/// 32 in door differ by exactly nothing.
func settled(_ room: Double) -> Double {
    abs(room) < 0.01 ? 0 : room
}

/// Picks the first option with comfortable room, or else the one with the most room.
/// Options go from easiest to hardest to carry out.
func easiest<Option>(_ options: [Option], room: (Option) -> Double) -> Option? {
    if let comfortable = options.first(where: { Fit(room: room($0)) == .fits }) {
        return comfortable
    }
    // `max(by:)` returns the last of equals. The easier option should win a tie.
    return options.reduce(nil) { best, option in
        guard let best else { return option }
        return room(option) > room(best) ? option : best
    }
}
