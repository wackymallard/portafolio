/// One piece of text found in a receipt image. Positions run from 0 to 1,
/// with the origin at the top left.
public struct TextFragment: Sendable {
    public let text: String
    /// The middle of the left edge and the middle of the right edge.
    /// They differ in height when the receipt was photographed at an angle.
    public let start: (x: Double, y: Double)
    public let end: (x: Double, y: Double)
    public let height: Double

    public init(text: String, start: (x: Double, y: Double), end: (x: Double, y: Double), height: Double) {
        self.text = text
        self.start = start
        self.end = end
        self.height = height
    }

    fileprivate var width: Double { end.x - start.x }
}

/// A line of the receipt as a person would read it.
public struct ReceiptRow: Equatable, Sendable {
    public let text: String
    /// Compared with other rows, this shows which text is printed large.
    public let height: Double

    public init(_ text: String, height: Double = 0) {
        self.text = text
        self.height = height
    }
}

public enum ReceiptLayout {
    /// Joins fragments that sit on the same line.
    ///
    /// Text recognition reports "TOTAL" on the left and "129.99" on the right as two
    /// separate finds. They only mean something once they're back on one line.
    public static func rows(from fragments: [TextFragment]) -> [ReceiptRow] {
        let slope = typicalSlope(of: fragments)
        /// Where the fragment would sit if the receipt were straight.
        func level(_ fragment: TextFragment) -> Double {
            (fragment.start.y + fragment.end.y) / 2 - slope * ((fragment.start.x + fragment.end.x) / 2 - 0.5)
        }

        var lines: [[TextFragment]] = []
        var lineLevel = 0.0
        for fragment in fragments.sorted(by: { level($0) < level($1) }) {
            let y = level(fragment)
            if let line = lines.last, y - lineLevel < min(fragment.height, line.map(\.height).max()!) / 2 {
                lines[lines.count - 1].append(fragment)
                lineLevel = (lineLevel * Double(line.count) + y) / Double(line.count + 1)
            } else {
                lines.append([fragment])
                lineLevel = y
            }
        }
        return lines.map { line in
            ReceiptRow(
                line.sorted { $0.start.x < $1.start.x }.map(\.text).joined(separator: " "),
                height: line.map(\.height).max()!)
        }
    }

    /// The median slope, counting wide fragments for more because their angle is more reliable.
    private static func typicalSlope(of fragments: [TextFragment]) -> Double {
        let slopes = fragments.filter { $0.width > 0.05 }
            .map { (slope: ($0.end.y - $0.start.y) / $0.width, weight: $0.width) }
            .sorted { $0.slope < $1.slope }
        var remaining = slopes.reduce(0) { $0 + $1.weight } / 2
        for (slope, weight) in slopes {
            remaining -= weight
            if remaining <= 0 { return slope }
        }
        return 0
    }
}
