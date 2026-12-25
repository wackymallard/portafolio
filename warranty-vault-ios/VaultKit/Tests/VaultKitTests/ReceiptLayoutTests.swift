import Testing

@testable import VaultKit

@Suite struct ReceiptLayoutTests {
    /// Lays out rows of (text, left edge, width) and tilts them by `slope`.
    func fragments(_ rows: [[(String, Double, Double)]], slope: Double = 0) -> [TextFragment] {
        rows.enumerated().flatMap { index, row in
            row.map { text, x, width in
                let y = 0.2 + Double(index) * 0.03
                return TextFragment(
                    text: text, start: (x, y + slope * x), end: (x + width, y + slope * (x + width)), height: 0.02)
            }
        }
    }

    let receipt = [
        [("NORTHGATE", 0.3, 0.4)],
        [("BLENDER", 0.1, 0.2), ("89.00", 0.8, 0.1)],
        [("TAX", 0.1, 0.1), ("7.00", 0.82, 0.08)],
        [("TOTAL", 0.1, 0.15), ("96.00", 0.8, 0.1)],
    ]
    let expected = ["NORTHGATE", "BLENDER 89.00", "TAX 7.00", "TOTAL 96.00"]

    @Test func joinsColumnsIntoRows() {
        // Recognition order isn't reading order.
        let shuffled = Array(fragments(receipt).reversed())
        #expect(ReceiptLayout.rows(from: shuffled).map(\.text) == expected)
    }

    @Test(arguments: [-0.12, -0.05, 0.05, 0.12])
    func straightensATiltedPhoto(slope: Double) {
        #expect(ReceiptLayout.rows(from: fragments(receipt, slope: slope)).map(\.text) == expected)
    }

    @Test func largeTextKeepsItsHeight() {
        let rows = ReceiptLayout.rows(from: [
            TextFragment(text: "Store", start: (0.2, 0.1), end: (0.8, 0.1), height: 0.05),
            TextFragment(text: "small", start: (0.2, 0.2), end: (0.4, 0.2), height: 0.01),
        ])
        #expect(rows.map(\.height) == [0.05, 0.01])
    }

    @Test func noTextGivesNoRows() {
        #expect(ReceiptLayout.rows(from: []).isEmpty)
    }
}
