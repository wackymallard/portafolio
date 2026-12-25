import Foundation
import Testing

@testable import VaultKit

@Suite struct CoverageTests {
    func coverage(_ start: Int, _ term: WarrantyTerm) -> Coverage { Coverage(purchased: d(start), term: term) }

    @Test func endDates() {
        #expect(coverage(20260303, .length(1, .year)).end == d(20270303))
        #expect(coverage(20260131, .length(1, .month)).end == d(20260228))
        #expect(coverage(20240229, .length(1, .year)).end == d(20250228))
        #expect(coverage(20260101, .length(90, .day)).end == d(20260401))
        #expect(coverage(20260101, .until(d(20280615))).end == d(20280615))
        #expect(coverage(20260101, .lifetime).end == nil)
    }

    @Test func statusChangesAtTheRightDays() {
        let year = coverage(20260101, .length(1, .year))
        #expect(year.status(on: d(20261201)) == .covered)  // 31 days left
        #expect(year.status(on: d(20261202)) == .endingSoon)  // 30 days left
        #expect(year.status(on: d(20270101)) == .endingSoon)  // The last day still counts.
        #expect(year.status(on: d(20270102)) == .ended)
        #expect(coverage(20000101, .lifetime).status(on: d(20270102)) == .covered)
    }

    @Test func fractionLeftStaysBetweenZeroAndOne() {
        let hundredDays = coverage(20260101, .length(100, .day))
        #expect(hundredDays.fractionLeft(on: d(20260101)) == 1)
        #expect(hundredDays.fractionLeft(on: d(20260126)) == 0.75)
        #expect(hundredDays.fractionLeft(on: d(20251201)) == 1)
        #expect(hundredDays.fractionLeft(on: d(20300101)) == 0)
        #expect(coverage(20260101, .until(d(20260101))).fractionLeft(on: d(20260101)) == 1)
        #expect(coverage(20260101, .lifetime).fractionLeft(on: d(20300101)) == 1)
    }

    @Test func remainingTimeInWords() {
        func text(_ day: Int) -> String {
            CoverageText.remaining(coverage(20200101, .until(d(20270101))), on: d(day))
        }
        #expect(text(20270102) == "Ended")
        #expect(text(20270101) == "Last day")
        #expect(text(20261231) == "1 day left")
        #expect(text(20261102) == "60 days left")
        #expect(text(20261101) == "2 months left")
        #expect(text(20250102) == "23 months left")
        #expect(text(20250101) == "2 years left")
        #expect(text(20231231) == "3 years left")
        #expect(CoverageText.remaining(coverage(20200101, .lifetime), on: d(20260101)) == "Lifetime")
    }

    @Test func sortsLifetimeLast() {
        let sorted = [
            coverage(20260101, .lifetime), coverage(20260101, .length(2, .year)), coverage(20260101, .length(1, .year)),
        ].sorted(by: Coverage.endsEarlier)
        #expect(sorted.map(\.end) == [d(20270101), d(20280101), nil])
    }

    @Test func daysThatDontExistAreRejected() {
        #expect(CalendarDay(key: 20260229) == nil)
        #expect(CalendarDay(key: 20240229) != nil)
        #expect(CalendarDay(year: 2026, month: 13, day: 1) == nil)
        #expect(CalendarDay(key: 0) == nil)
    }

    @Test(arguments: ["Pacific/Auckland", "America/Los_Angeles", "Africa/Cairo", "UTC"])
    func daysSurviveAnyTimeZone(id: String) {
        let zone = TimeZone(identifier: id)!
        #expect(CalendarDay(d(20260424).date(timeZone: zone), timeZone: zone) == d(20260424))
    }
}

@Suite struct ItemDetailsTests {
    var reading: ReceiptReading {
        var reading = ReceiptReading()
        reading.store = "Northgate"
        reading.purchaseDay = d(20260401)
        reading.items = [.init(name: "Sony WH1000XM5", price: 348), .init(name: "Cable", price: 10)]
        reading.total = 380
        reading.currency = "EUR"
        reading.term = .length(2, .year)
        reading.serialNumber = "ABC123"
        return reading
    }

    @Test func fillsAnEmptyForm() {
        var details = ItemDetails()
        details.fillBlanks(from: reading)
        #expect(details.name == "Sony WH1000XM5")
        #expect(details.category == .electronics)
        #expect(details.price == 348)
        #expect(details.currency == "EUR")
        #expect(details.store == "Northgate")
        #expect(details.purchaseDay == d(20260401))
        #expect(details.term == .length(2, .year))
        #expect(details.serialNumber == "ABC123")
    }

    @Test func keepsWhatTheOwnerTyped() {
        var details = ItemDetails()
        details.name = "Dad's headphones"
        details.store = "Corner shop"
        details.purchaseDay = d(20260101)
        details.term = .lifetime
        details.price = 5
        details.currency = "USD"
        details.category = .other
        details.serialNumber = "X"
        let typed = details
        details.fillBlanks(from: reading)
        #expect(details == typed)
    }

    @Test func usesTheTotalWhenNoItemWasRead() {
        var totalOnly = reading
        totalOnly.items = []
        var details = ItemDetails()
        details.fillBlanks(from: totalOnly)
        #expect(details.name.isEmpty)
        #expect(details.price == 380)
    }

    @Test func guessesCategories() {
        #expect(ItemCategory.guess(from: "Dyson V15 Detect") == .appliances)
        #expect(ItemCategory.guess(from: "DEWALT 20V drill") == .tools)
        #expect(ItemCategory.guess(from: "Portátil Lenovo") == .electronics)
        #expect(ItemCategory.guess(from: "Mystery box") == nil)
    }
}

@Suite struct ReminderPlannerTests {
    let settings = ReminderSettings(time: .init(hour: 9), leadDays: [30, 7])
    let morning = TimeOfDay(hour: 7)

    func item(ends: Int) -> RemindableItem { RemindableItem(id: UUID(), name: "Item \(ends)", end: d(ends)) }

    @Test func remindsBeforeTheEnd() {
        let plan = ReminderPlanner.plan([item(ends: 20260301)], settings: settings, today: d(20260101), now: morning)
        #expect(plan.map(\.day) == [d(20260130), d(20260222)])
        #expect(plan.map(\.daysLeft) == [30, 7])
    }

    @Test func skipsRemindersThatAreAlreadyInThePast() {
        let items = [item(ends: 20260131), item(ends: 20260105), item(ends: 20250101)]
        // 30 days before 31 January is today, and 9:00 is still ahead.
        let before = ReminderPlanner.plan(items, settings: settings, today: d(20260101), now: morning)
        #expect(before.map(\.day) == [d(20260101), d(20260124)])
        for now in [TimeOfDay(hour: 9), TimeOfDay(hour: 20)] {
            let after = ReminderPlanner.plan(items, settings: settings, today: d(20260101), now: now)
            #expect(after.map(\.day) == [d(20260124)])
        }
    }

    @Test func canRemindOnTheLastDay() {
        let lastDay = ReminderSettings(time: .init(hour: 9), leadDays: [0])
        let plan = ReminderPlanner.plan([item(ends: 20260101)], settings: lastDay, today: d(20260101), now: morning)
        #expect(plan.map(\.daysLeft) == [0])
    }

    @Test func noLeadDaysMeansNoReminders() {
        let off = ReminderSettings(time: .init(hour: 9), leadDays: [])
        #expect(ReminderPlanner.plan([item(ends: 20270101)], settings: off, today: d(20260101), now: morning).isEmpty)
    }

    @Test func everyItemsNextReminderSurvivesTheLimit() {
        // 50 items with two reminders each is 100, but iOS only keeps 64.
        let items = (0..<50).map { RemindableItem(id: UUID(), name: "\($0)", end: d(20270101).adding($0 * 10, .day)) }
        let plan = ReminderPlanner.plan(items, settings: settings, today: d(20260101), now: morning)
        #expect(plan.count == ReminderPlanner.limit)
        #expect(Set(plan.map(\.itemID)).count == 50)
        #expect(plan.map(\.day) == plan.map(\.day).sorted())
        #expect(Set(plan.map(\.id)).count == plan.count)
    }
}
