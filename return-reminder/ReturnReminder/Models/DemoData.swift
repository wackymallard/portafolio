#if DEBUG
import ReturnReminderCore
import SwiftData
import UIKit

/// Sample content for the simulator, which has no camera. Left out of release builds.
enum DemoData {
    /// Launch with `-demoData` to start with sample receipts that are never saved to disk.
    static var isRequested: Bool { ProcessInfo.processInfo.arguments.contains("-demoData") }

    @MainActor
    static func fill(_ context: ModelContext) {
        let today = CalendarDay(.now)
        func add(_ merchant: String, _ note: String, total: String, boughtDaysAgo: Int, window: Int? = nil, status: ReceiptStatus = .active) {
            var parsed = ParsedReceipt()
            parsed.merchant = merchant
            parsed.purchaseDay = today.adding(days: -boughtDaysAgo)
            parsed.total = Decimal(string: total)
            parsed.currencyCode = "USD"
            if let window { parsed.printedWindows = [window] }
            var draft = ReceiptDraft(parsed, today: today, standardWindow: 30)
            draft.note = note
            let receipt = Receipt(draft: draft)
            receipt.status = status
            context.insert(receipt)
        }
        add("Best Buy", "Wireless headphones", total: "149.99", boughtDaysAgo: 14)
        add("Zara", "Wool coat, size M", total: "119.00", boughtDaysAgo: 25)
        add("Corner Books", "Two gift copies", total: "42.50", boughtDaysAgo: 2, window: 14)
        add("Target", "Desk lamp", total: "84.05", boughtDaysAgo: 5)
        add("IKEA", "Shelf brackets", total: "36.00", boughtDaysAgo: 40)
        add("H&M", "Sweater", total: "34.99", boughtDaysAgo: 33)
        add("Sephora", "Gift set", total: "58.00", boughtDaysAgo: 12, status: .returned)
    }

    /// The text of the sample receipt, with dates relative to `today`.
    static func sampleLines(today: CalendarDay) -> [(left: String, right: String)] {
        func us(_ day: CalendarDay) -> String { String(format: "%02d/%02d/%04d", day.month, day.day, day.year) }
        let bought = today.adding(days: -3)
        return [
            ("NORTHSIDE OUTFITTERS", ""),
            ("418 Harbor Avenue", ""),
            ("Date: \(us(bought))", "14:32"),
            ("", ""),
            ("Rain jacket", "89.00"),
            ("Wool socks", "14.50"),
            ("SUBTOTAL", "103.50"),
            ("TAX", "8.54"),
            ("TOTAL", "$112.04"),
            ("", ""),
            ("Returns accepted within 45 days", ""),
            ("with this receipt.", "")
        ]
    }

    /// Draws the sample receipt the way a scan of it would look.
    static func sampleReceipt(today: CalendarDay = CalendarDay(.now)) -> UIImage {
        let lines = sampleLines(today: today)
        let size = CGSize(width: 900, height: 140 + CGFloat(lines.count) * 64)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor(white: 0.97, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let attributes: [NSAttributedString.Key: Any] = [
                .font: UIFont.monospacedSystemFont(ofSize: 34, weight: .regular),
                .foregroundColor: UIColor(white: 0.12, alpha: 1)
            ]
            for (index, line) in lines.enumerated() {
                let y = 70 + CGFloat(index) * 64
                (line.left as NSString).draw(at: CGPoint(x: 60, y: y), withAttributes: attributes)
                let width = (line.right as NSString).size(withAttributes: attributes).width
                (line.right as NSString).draw(at: CGPoint(x: size.width - 60 - width, y: y), withAttributes: attributes)
            }
        }
    }
}
#endif
