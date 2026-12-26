import XCTest
@testable import ReturnReminderCore

final class CalendarDayTests: XCTestCase {
    func testRejectsDaysThatDoNotExist() {
        XCTAssertNil(CalendarDay(year: 2027, month: 2, day: 29))
        XCTAssertNotNil(CalendarDay(year: 2028, month: 2, day: 29))
        XCTAssertNil(CalendarDay(key: 2027_13_01))
        XCTAssertNil(CalendarDay(key: 0))
    }

    func testArithmeticCrossesYearsAndClockChanges() {
        let day = CalendarDay(key: 2026_12_24)!
        XCTAssertEqual(day.adding(days: 90).key, 2027_03_24)
        XCTAssertEqual(day.days(until: day.adding(days: 90)), 90)
        XCTAssertEqual(day.days(until: day.adding(days: -3)), -3)
    }

    func testDayDependsOnTimeZoneOnlyWhenConverted() {
        let instant = Date(timeIntervalSince1970: 1_798_160_400) // 2026-12-25 01:00 UTC
        XCTAssertEqual(CalendarDay(instant, timeZone: TimeZone(identifier: "UTC")!).key, 2026_12_25)
        XCTAssertEqual(CalendarDay(instant, timeZone: TimeZone(identifier: "America/Los_Angeles")!).key, 2026_12_24)
    }
}

final class ReceiptDraftTests: XCTestCase {
    private let today = CalendarDay(key: 2026_12_24)!

    private func draft(_ change: (inout ParsedReceipt) -> Void = { _ in }) -> ReceiptDraft {
        var parsed = ParsedReceipt()
        parsed.purchaseDay = CalendarDay(key: 2026_12_20)!
        change(&parsed)
        return ReceiptDraft(parsed, today: today, standardWindow: 30)
    }

    func testDeadlinePrefersReceiptThenStoreThenStandard() {
        let printedDate = draft {
            $0.merchant = "Target"; $0.printedWindows = [15]; $0.printedDeadline = CalendarDay(key: 2027_02_01)!
        }
        XCTAssertEqual(printedDate.source, .printedDate)
        XCTAssertEqual(printedDate.deadline.key, 2027_02_01)

        let printedWindow = draft { $0.merchant = "Target"; $0.printedWindows = [15, 30] }
        XCTAssertEqual(printedWindow.source, .printedWindow)
        XCTAssertEqual(printedWindow.deadline.key, 2027_01_04)
        XCTAssertEqual(printedWindow.alerts, [.severalWindows([15, 30])])

        let store = draft { $0.merchant = "Target" }
        XCTAssertEqual(store.source, .store)
        XCTAssertEqual(store.deadline.key, 2027_03_20)

        let standard = draft()
        XCTAssertEqual(standard.source, .standard)
        XCTAssertEqual(standard.deadline.key, 2027_01_19)
    }

    func testMissingPurchaseDateFallsBackToTodayAndSaysSo() {
        var draft = draft { $0.purchaseDay = nil }
        XCTAssertEqual(draft.purchaseDay, today)
        XCTAssertEqual(draft.alerts, [.purchaseDateNotFound])
        draft.setPurchaseDay(CalendarDay(key: 2026_12_01)!)
        XCTAssertEqual(draft.alerts, [])
        XCTAssertEqual(draft.deadline.key, 2026_12_31)
    }

    func testTypingAStoreNameUpdatesTheWindow() {
        var draft = ReceiptDraft(today: today, standardWindow: 30)
        XCTAssertEqual(draft.alerts, [])
        draft.setMerchant("Apple")
        XCTAssertEqual(draft.deadline, today.adding(days: 14))
        draft.setMerchant("Applebee's")
        XCTAssertEqual(draft.source, .standard)
        XCTAssertEqual(draft.deadline, today.adding(days: 30))
    }

    func testEditsNeverReplaceAPrintedOrCustomDeadline() {
        var printed = draft { $0.printedDeadline = CalendarDay(key: 2027_02_01)! }
        printed.setMerchant("Target")
        printed.setPurchaseDay(CalendarDay(key: 2026_12_22)!)
        XCTAssertEqual(printed.deadline.key, 2027_02_01)
        XCTAssertEqual(printed.source, .printedDate)

        var custom = draft()
        custom.setDeadline(CalendarDay(key: 2027_01_05)!)
        custom.setMerchant("Target")
        XCTAssertEqual(custom.deadline.key, 2027_01_05)
        XCTAssertEqual(custom.source, .custom)
    }

    func testDeadlineIsNeverBeforePurchase() {
        var draft = draft()
        draft.setDeadline(CalendarDay(key: 2026_12_01)!)
        XCTAssertEqual(draft.deadline, draft.purchaseDay)
        draft.setPurchaseDay(CalendarDay(key: 2026_12_23)!)
        XCTAssertEqual(draft.deadline.key, 2026_12_23)
    }
}

final class ReminderPlannerTests: XCTestCase {
    private let zone = TimeZone(identifier: "America/New_York")!
    private let preferences = ReminderPreferences(daysBefore: [7, 1, 0], hour: 9, minute: 0)

    private func now(_ key: Int, hour: Int) -> Date { CalendarDay(key: key)!.date(hour: hour, timeZone: zone) }

    func testPlansEachReminderAtTheChosenTime() {
        let plan = ReminderPlanner.plan(deadlines: [UUID(): CalendarDay(key: 2027_01_08)!], preferences: preferences,
                                        now: now(2026_12_24, hour: 12), timeZone: zone)
        XCTAssertEqual(plan.map(\.day.key), [2027_01_01, 2027_01_07, 2027_01_08])
        XCTAssertEqual(plan.map(\.daysLeft), [7, 1, 0])
        XCTAssertEqual(plan.first?.fireDate, now(2027_01_01, hour: 9))
    }

    func testSkipsRemindersWhoseTimeHasPassed() {
        let deadline = [UUID(): CalendarDay(key: 2026_12_25)!]
        XCTAssertEqual(ReminderPlanner.plan(deadlines: deadline, preferences: preferences,
                                            now: now(2026_12_24, hour: 8), timeZone: zone).map(\.daysLeft), [1, 0])
        XCTAssertEqual(ReminderPlanner.plan(deadlines: deadline, preferences: preferences,
                                            now: now(2026_12_24, hour: 10), timeZone: zone).map(\.daysLeft), [0])
        XCTAssertEqual(ReminderPlanner.plan(deadlines: deadline, preferences: preferences,
                                            now: now(2026_12_25, hour: 9), timeZone: zone), [])
    }

    func testKeepsTheSoonestWhenThereAreTooMany() {
        let start = CalendarDay(key: 2027_01_08)!
        let deadlines = Dictionary(uniqueKeysWithValues: (0..<40).map { (UUID(), start.adding(days: $0)) })
        let plan = ReminderPlanner.plan(deadlines: deadlines, preferences: preferences,
                                        now: now(2026_12_24, hour: 12), timeZone: zone)
        XCTAssertEqual(plan.count, ReminderPlanner.limit)
        XCTAssertLessThan(ReminderPlanner.limit, 64)
        XCTAssertEqual(plan.map(\.fireDate), plan.map(\.fireDate).sorted())
        XCTAssertEqual(plan.first?.day.key, 2027_01_01)
        XCTAssertEqual(Set(plan.map(\.identifier)).count, plan.count)
    }

    func testReminderTimeHoldsAcrossClockChange() {
        // US clocks go forward on March 14, 2027.
        let plan = ReminderPlanner.plan(deadlines: [UUID(): CalendarDay(key: 2027_03_15)!], preferences: preferences,
                                        now: now(2027_03_01, hour: 0), timeZone: zone)
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        XCTAssertEqual(plan.map { calendar.component(.hour, from: $0.fireDate) }, [9, 9, 9])
    }
}

final class TextRowsTests: XCTestCase {
    func testRejoinsTextSplitAcrossARow() {
        let rows = TextRows.build(from: [
            TextFragment(text: "$84.05", minX: 0.8, midY: 0.502, height: 0.02),
            TextFragment(text: "TARGET", minX: 0.4, midY: 0.1, height: 0.04),
            TextFragment(text: "TOTAL", minX: 0.1, midY: 0.5, height: 0.02),
            TextFragment(text: "VISA", minX: 0.1, midY: 0.525, height: 0.02)
        ])
        XCTAssertEqual(rows, ["TARGET", "TOTAL $84.05", "VISA"])
    }
}

final class MoneyInputTests: XCTestCase {
    func testReadsAmountsInEitherStyle() {
        let cases: [(String, String?)] = [
            ("84", "84"), ("84.5", "84.5"), ("84,05", "84.05"), ("$1,234.56", "1234.56"), ("1.234,56 €", "1234.56"),
            ("1,234", "1234"), (".99", "0.99"), ("12.", "12"), ("", nil), ("abc", nil), (".", nil)
        ]
        for (text, expected) in cases {
            XCTAssertEqual(MoneyInput.parse(text), expected.flatMap { Decimal(string: $0) }, text)
        }
    }
}
