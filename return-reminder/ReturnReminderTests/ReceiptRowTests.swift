import ReturnReminderCore
import SwiftData
import SwiftUI
import XCTest
@testable import ReturnReminder

final class ReceiptRowTests: XCTestCase {
    /// The room a list row has on the narrowest iPhone that runs iOS 17.
    private let narrowRow: CGFloat = 285

    @MainActor
    func testReturnDatesStayOnOneLine() throws {
        let container = try ModelContainer(for: Receipt.self, ReceiptPage.self,
                                           configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        let today = CalendarDay(.now)

        func rowHeight(daysLeft: Int) -> CGFloat {
            var draft = ReceiptDraft(today: today, standardWindow: 30)
            draft.setMerchant("Best Buy")
            draft.setDeadline(today.adding(days: daysLeft))
            draft.total = Decimal(string: "1149.99")
            draft.note = "Wireless headphones"
            let receipt = Receipt(draft: draft)
            container.mainContext.insert(receipt)
            let host = UIHostingController(rootView: ReceiptRow(receipt: receipt, today: today))
            return host.sizeThatFits(in: CGSize(width: narrowRow, height: .greatestFiniteMagnitude)).height
        }

        let oneLine = rowHeight(daysLeft: 0) // "Return today"
        XCTAssertGreaterThan(oneLine, 0)
        // Every weekday and month, and dates far enough away to show the year.
        for daysLeft in Array(1...7) + Array(stride(from: 30, through: 360, by: 30)) {
            XCTAssertEqual(rowHeight(daysLeft: daysLeft), oneLine, accuracy: 0.5, "\(daysLeft) days left")
        }
    }
}
