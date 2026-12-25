import Foundation

/// One piece of recognized text and where it sits on the page.
/// Coordinates are fractions of the page, with (0, 0) at the top left.
public struct TextFragment: Sendable {
    public let text: String
    public let minX: Double
    public let midY: Double
    public let height: Double

    public init(text: String, minX: Double, midY: Double, height: Double) {
        self.text = text
        self.minX = minX
        self.midY = midY
        self.height = height
    }
}

public enum TextRows {
    /// Joins fragments that sit on the same printed line.
    ///
    /// Text recognition reads "TOTAL" and "84.12" as two separate fragments when there is a gap
    /// between them, so they have to be put back on one row before the total can be found.
    public static func build(from fragments: [TextFragment]) -> [String] {
        var rows: [[TextFragment]] = []
        for fragment in fragments.sorted(by: { $0.midY < $1.midY }) {
            if let last = rows.last?.last,
               abs(fragment.midY - last.midY) < min(fragment.height, last.height) * 0.5 {
                rows[rows.count - 1].append(fragment)
            } else {
                rows.append([fragment])
            }
        }
        return rows.map { row in
            row.sorted { $0.minX < $1.minX }.map(\.text).joined(separator: " ")
        }
    }
}
