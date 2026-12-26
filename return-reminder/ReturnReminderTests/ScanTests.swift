import ReturnReminderCore
import SwiftData
import XCTest
@testable import ReturnReminder

/// Runs the real text recognition on a drawn receipt, end to end.
final class ScanTests: XCTestCase {
    private let today = CalendarDay(key: 2026_12_24)!

    func testReadsAReceiptImage() async throws {
        let image = DemoData.sampleReceipt(today: today)
        let rows = try ReceiptScanner.recognizeRows(in: image)
        let scan = try await ReceiptScanner.read([image], today: today)
        let details = "Recognized rows:\n" + rows.joined(separator: "\n")

        XCTAssertEqual(scan.parsed.merchant, "Northside Outfitters", details)
        XCTAssertEqual(scan.parsed.purchaseDay?.key, 2026_12_21, details)
        XCTAssertEqual(scan.parsed.total, Decimal(string: "112.04"), details)
        XCTAssertEqual(scan.parsed.printedWindows, [45], details)
        XCTAssertEqual(scan.pages.count, 1)

        let draft = ReceiptDraft(scan.parsed, today: today, standardWindow: 30)
        XCTAssertEqual(draft.deadline.key, 2027_02_04)
    }

    func testReadsASidewaysPhoto() throws {
        let upright = DemoData.sampleReceipt(today: today)
        // Stored rotated, with the orientation flag that says how to turn it back.
        let sideways = UIImage(cgImage: try XCTUnwrap(rotated(upright).cgImage), scale: 1, orientation: .right)
        let rows = try ReceiptScanner.recognizeRows(in: sideways)
        XCTAssertTrue(rows.contains { $0.contains("TOTAL") && $0.contains("112.04") }, rows.joined(separator: "\n"))
    }

    /// Turns the pixels a quarter turn counterclockwise.
    private func rotated(_ image: UIImage) -> UIImage {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let size = CGSize(width: image.size.height, height: image.size.width)
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            context.cgContext.translateBy(x: 0, y: size.height)
            context.cgContext.rotate(by: -.pi / 2)
            image.draw(at: .zero)
        }
    }

    @MainActor
    func testReceiptSurvivesSavingAndReloading() throws {
        let container = try ModelContainer(for: Receipt.self, ReceiptPage.self,
                                           configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        var draft = ReceiptDraft(today: today, standardWindow: 30)
        draft.setMerchant("Best Buy")
        draft.total = Decimal(string: "149.99")
        container.mainContext.insert(Receipt(draft: draft, pages: [Data([1]), Data([2])]))
        try container.mainContext.save()

        let saved = try XCTUnwrap(ModelContext(container).fetch(FetchDescriptor<Receipt>()).first)
        XCTAssertEqual(saved.merchant, "Best Buy")
        XCTAssertEqual(saved.deadline, today.adding(days: 15))
        XCTAssertEqual(saved.source, .store)
        XCTAssertEqual(saved.status, .active)
        XCTAssertEqual(saved.total, Decimal(string: "149.99"))
        XCTAssertEqual(saved.sortedPages.map(\.imageData), [Data([1]), Data([2])])
    }
}
