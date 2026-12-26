import XCTest
@testable import ReturnReminderCore

final class ReceiptParserTests: XCTestCase {
    private let today = CalendarDay(key: 2026_12_24)!

    private func parse(_ text: String, dayFirst: Bool = false) -> ParsedReceipt {
        ReceiptParser(today: today, dayFirst: dayFirst).parse(text.components(separatedBy: "\n"))
    }

    // MARK: Whole receipts

    func testStoreReceiptWithPrintedReturnDate() {
        let receipt = parse("""
        TARGET
        Expect More. Pay Less.
        1200 Harbor Blvd - 555-201-3344
        12/19/2026 04:12 PM
        081092114 THRESHOLD LAMP   $45.00
        SUBTOTAL   $78.00
        T = CA TAX 7.75% on $78.00   $6.05
        TOTAL   $84.05
        VISA CHARGE   $84.05
        Return by 03/19/2027 for a refund with receipt
        """)
        XCTAssertEqual(receipt.merchant, "Target")
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_19)
        XCTAssertFalse(receipt.purchaseDayIsAmbiguous)
        XCTAssertEqual(receipt.total, Decimal(string: "84.05"))
        XCTAssertEqual(receipt.printedDeadline?.key, 2027_03_19)
    }

    func testPolicyTableWithDateOnNextLine() {
        let receipt = parse("""
        THE HOME DEPOT
        More saving. More doing.
        0412 00061 23718   12/20/26 09:41 AM
        SUBTOTAL 142.10
        SALES TAX 11.72
        TOTAL $153.82
        RETURN POLICY DEFINITIONS
        POLICY ID   DAYS   POLICY EXPIRES ON
        A   1   90   03/20/2027
        """)
        XCTAssertEqual(receipt.merchant, "Home Depot")
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_20)
        XCTAssertEqual(receipt.total, Decimal(string: "153.82"))
        XCTAssertEqual(receipt.printedDeadline?.key, 2027_03_20)
    }

    func testIndependentShopWithPolicyWrappedOverLines() {
        let receipt = parse("""
        JOE'S HARDWARE & SUPPLY
        18 Mill Road
        Dec 21, 2026
        Hammer 24.99
        Total
        27.05
        Items may be returned with this
        receipt within 14 days of
        purchase in original packaging.
        """)
        XCTAssertEqual(receipt.merchant, "Joe's Hardware & Supply")
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_21)
        XCTAssertEqual(receipt.total, Decimal(string: "27.05"))
        XCTAssertNil(receipt.printedDeadline)
        XCTAssertEqual(receipt.printedWindows, [14])
    }

    func testSpanishReceipt() {
        let receipt = parse("""
        ZAPATERÍA LA ESTRELLA
        Calle Mayor 12, Madrid
        NIF B12345678
        Fecha: 03/12/2026 18:22
        BOTAS PIEL   1.249,90 €
        IVA 21%   216,92
        TOTAL A PAGAR   1.249,90 €
        Dispone de 15 días para cambios o devoluciones
        ¡Gracias por su compra!
        """, dayFirst: true)
        XCTAssertEqual(receipt.merchant, "Zapatería La Estrella")
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_03)
        XCTAssertEqual(receipt.total, Decimal(string: "1249.90"))
        XCTAssertEqual(receipt.currencyCode, "EUR")
        XCTAssertEqual(receipt.printedWindows, [15])
    }

    func testUnreadableReceiptLeavesFieldsEmpty() {
        XCTAssertEqual(parse("~~ -- ..\n0 0 0"), ParsedReceipt())
        XCTAssertEqual(parse(""), ParsedReceipt())
    }

    // MARK: Merchant

    func testMerchantSkipsGreetingsAndAddresses() {
        XCTAssertEqual(parse("WELCOME TO OUR STORE\n221 Baker Street\nCorner Books\n12/20/2026").merchant, "Corner Books")
    }

    func testEverydayWordsAreNotMistakenForStores() {
        XCTAssertEqual(parse("Green Grocer\nGALA APPLE 1.20\nTOTAL 1.20").merchant, "Green Grocer")
        XCTAssertNil(StorePolicy.match("Applebee's"))
        XCTAssertNil(StorePolicy.match("Bizarra"))
        XCTAssertEqual(StorePolicy.match("Apple Store, Fifth Avenue")?.name, "Apple")
        XCTAssertEqual(StorePolicy.match("H & M Hennes")?.name, "H&M")
        XCTAssertEqual(parse("LIBRERIA SOL, S.A.").merchant, "Libreria Sol, S.A.")
        XCTAssertEqual(StorePolicy.match("MACY’S")?.name, "Macy's")
    }

    // MARK: Dates

    func testDateFormats() {
        for text in ["2026-12-09", "12/09/2026", "12/09/26", "12.09.2026", "12-09-26", "Dec 9, 2026", "DEC. 09 2026",
                     "December 9th, 2026", "9 Dec 2026", "09DEC26", "09-Dec-2026", "9 de diciembre de 2026", "Wed Dec 9 2026 10:15"] {
            XCTAssertEqual(parse("Shop\n\(text)").purchaseDay?.key, 2026_12_09, text)
        }
    }

    func testNumericDateUsesRegionOrderAndSaysSoWhenUnsure() {
        let american = parse("Shop\n03/04/2026")
        XCTAssertEqual(american.purchaseDay?.key, 2026_03_04)
        XCTAssertTrue(american.purchaseDayIsAmbiguous)

        let european = parse("Shop\n03/04/2026", dayFirst: true)
        XCTAssertEqual(european.purchaseDay?.key, 2026_04_03)
        XCTAssertTrue(european.purchaseDayIsAmbiguous)
    }

    func testNumericDateIsNotAmbiguousWhenOnlyOneReadingWorks() {
        // Day 20 can't be a month.
        let receipt = parse("Shop\n12/20/2026", dayFirst: true)
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_20)
        XCTAssertFalse(receipt.purchaseDayIsAmbiguous)
    }

    func testRecentDateIsNotAmbiguousWhenTheOtherReadingIsMonthsOld() {
        // Dec 2 was three weeks ago; Feb 12 was ten months ago.
        XCTAssertFalse(parse("Shop\n12/02/2026").purchaseDayIsAmbiguous)

        let european = parse("Shop\n12/02/2026", dayFirst: true)
        XCTAssertEqual(european.purchaseDay?.key, 2026_02_12)
        XCTAssertTrue(european.purchaseDayIsAmbiguous)

        // Dec 11 and Nov 12 are both recent.
        XCTAssertTrue(parse("Shop\n12/11/2026").purchaseDayIsAmbiguous)
    }

    func testFutureReadingOfPurchaseDateIsRejected() {
        let receipt = ReceiptParser(today: CalendarDay(key: 2027_01_10)!, dayFirst: true).parse(["Shop", "01/05/2027"])
        XCTAssertEqual(receipt.purchaseDay?.key, 2027_01_05)
        XCTAssertFalse(receipt.purchaseDayIsAmbiguous)
    }

    func testNumbersThatAreNotDates() {
        for text in ["Tel 555-12-3456", "Tel 12-34-56-78", "Dec 24 10:32", "Item 13/45/2026", "1.29 0.99"] {
            XCTAssertNil(parse("Shop\n\(text)").purchaseDay, text)
        }
    }

    func testLabeledDateWinsAndUnrelatedDatesAreSkipped() {
        let receipt = parse("Shop\nMember since 05/14/2024\nPrinted 12/22/2026\nDate: 12/18/2026")
        XCTAssertEqual(receipt.purchaseDay?.key, 2026_12_18)
    }

    // MARK: Total

    func testTotalIgnoresLookalikes() {
        let receipt = parse("""
        Shop
        SUB-TOTAL 40.00
        TOTAL TAX 3.30
        TOTAL ITEMS 4
        TOTAL SAVINGS 12.00
        TOTAL 1,043.30
        CASH 1,100.00
        CHANGE 56.70
        """)
        XCTAssertEqual(receipt.total, Decimal(string: "1043.30"))
    }

    func testTotalIsNotGuessed() {
        XCTAssertNil(parse("Shop\nCoffee 4.50\nCash 10.00").total)
    }

    // MARK: Return policy

    func testDayCountsAboutOtherThingsAreIgnored() {
        XCTAssertEqual(parse("Shop\n90 day limited warranty on parts").printedWindows, [])
        XCTAssertEqual(parse("Shop\nComplete our survey within 7 days").printedWindows, [])
        XCTAssertEqual(parse("Shop\nRefunds are processed within 10 days").printedWindows, [])
        XCTAssertEqual(parse("Shop\nReturns accepted within 30 days.\nTake our survey within 7 days").printedWindows, [30])
    }

    func testWindowPhrasings() {
        for text in ["30-day return policy", "Returns within 30 days", "No refund after 30 days", "Exchanges: 30 DAYS with receipt",
                     "returned within thirty (30) days", "You have 30 calendar days to return", "Need to return it? You have 30 days.",
                     "Devoluciones: 30 días"] {
            XCTAssertEqual(parse("Shop\n\(text)").printedWindows, [30], text)
        }
    }

    func testSeveralWindowsAreAllReported() {
        XCTAssertEqual(parse("Shop\nReturns: 30 days. Electronics returns: 15 days.").printedWindows, [15, 30])
    }

    func testReturnByPhrasings() {
        for text in ["Return by 01/20/2027", "Returns accepted through Jan 20, 2027", "Last day to return: 01/20/2027",
                     "Items can be returned until\n01/20/2027", "Return deadline 20 Jan 2027",
                     "Return window closes on Jan 20, 2027", "Devoluciones hasta el 20 de enero de 2027"] {
            XCTAssertEqual(parse("Shop\n12/20/2026\n\(text)").printedDeadline?.key, 2027_01_20, text)
        }
    }

    func testFinalSale() {
        XCTAssertTrue(parse("Shop\nALL SALES FINAL").allSalesFinal)
        XCTAssertTrue(parse("Shop\nNo refunds or\nexchanges").allSalesFinal)
        XCTAssertFalse(parse("Shop\nFinal sale items cannot be returned").allSalesFinal)
    }
}
