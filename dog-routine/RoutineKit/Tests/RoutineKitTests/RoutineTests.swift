import Foundation
import Testing
@testable import RoutineKit

struct RoutineTests {
    private let mom = Member(name: "Mom", colorIndex: 0)
    private let sam = Member(name: "Sam", colorIndex: 1)

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York")!
        return calendar
    }

    private func time(_ day: Int, _ hour: Int, _ minute: Int = 0) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: 3, day: day, hour: hour, minute: minute))!
    }

    private func routine(meals: Int = 2, _ events: [CareEvent] = []) -> Routine {
        var routine = Routine()
        routine.save(.dog(Dog(name: "Luna", mealsPerDay: meals)))
        routine.save(.member(mom))
        routine.save(.member(sam))
        for event in events { routine.save(.event(event)) }
        return routine
    }

    // MARK: Who was last

    @Test func lastEventIsTheMostRecentOneRegardlessOfEntryOrder() {
        let dinner = CareEvent(kind: .meal, memberID: sam.id, date: time(10, 18))
        let breakfast = CareEvent(kind: .meal, memberID: mom.id, date: time(10, 7))
        let walk = CareEvent(kind: .walk, memberID: mom.id, date: time(10, 20))
        let routine = routine([dinner, walk, breakfast])

        #expect(routine.lastEvent(of: .meal) == dinner)
        #expect(routine.lastEvent(of: .walk) == walk)
        #expect(routine.events == [walk, dinner, breakfast])
    }

    @Test func movingAnEntryEarlierChangesWhoWasLast() {
        let breakfast = CareEvent(kind: .meal, memberID: mom.id, date: time(10, 7))
        var second = CareEvent(kind: .meal, memberID: sam.id, date: time(10, 9))
        var routine = routine([breakfast, second])
        second.date = time(10, 6)
        routine.save(.event(second))

        #expect(routine.lastEvent(of: .meal) == breakfast)
        #expect(routine.events.count == 2)
    }

    @Test func nothingLoggedYet() {
        #expect(routine().lastEvent(of: .meal) == nil)
        #expect(routine().days(calendar: calendar) == [])
    }

    @Test func countsStartOverAtMidnight() {
        let routine = routine([
            CareEvent(kind: .meal, memberID: mom.id, date: time(9, 23, 59)),
            CareEvent(kind: .meal, memberID: mom.id, date: time(10, 0, 1)),
            CareEvent(kind: .walk, memberID: mom.id, date: time(10, 9)),
        ])
        #expect(routine.count(of: .meal, on: time(10, 12), calendar: calendar) == 1)
        #expect(routine.count(of: .meal, on: time(9, 12), calendar: calendar) == 1)
    }

    @Test func daysAreGroupedNewestFirstAcrossTheClockChange() {
        // US clocks go forward on March 8, 2026, so that day is 23 hours long.
        let events = [time(9, 0, 30), time(8, 23, 30), time(8, 0, 30), time(7, 23, 30)]
            .map { CareEvent(kind: .meal, memberID: mom.id, date: $0) }
        let days = routine(events).days(calendar: calendar)

        #expect(days.map(\.start) == [time(9, 0), time(8, 0), time(7, 0)])
        #expect(days.map { $0.count(of: .meal) } == [1, 2, 1])
        #expect(days[1].events == [events[1], events[2]])
    }

    @Test func removedMembersKeepTheirNameInHistory() {
        var routine = routine()
        var gone = sam
        gone.isRemoved = true
        routine.save(.member(gone))

        #expect(routine.activeMembers == [mom])
        #expect(routine.member(sam.id)?.name == "Sam")
    }

    // MARK: Cautions

    @Test func feedingAgainSoonAsksFirst() {
        let breakfast = CareEvent(kind: .meal, memberID: mom.id, date: time(10, 7))
        let routine = routine([breakfast])
        #expect(routine.caution(logging: .meal, at: time(10, 9, 59), calendar: calendar) == .tooSoon(breakfast))
        #expect(routine.caution(logging: .meal, at: time(10, 10), calendar: calendar) == nil)
        #expect(routine.caution(logging: .walk, at: time(10, 7, 5), calendar: calendar) == nil)
    }

    @Test func soonAlsoAppliesToAnEntryAddedForEarlier() {
        let dinner = CareEvent(kind: .meal, memberID: mom.id, date: time(10, 18))
        #expect(routine([dinner]).caution(logging: .meal, at: time(10, 17), calendar: calendar) == .tooSoon(dinner))
    }

    @Test func anExtraMealAsksFirstButAnExtraWalkDoesNot() {
        let dinner = CareEvent(kind: .meal, memberID: sam.id, date: time(10, 17))
        var events = [CareEvent(kind: .meal, memberID: mom.id, date: time(10, 7)), dinner]
        events += [6, 9, 12, 15].map { CareEvent(kind: .walk, memberID: mom.id, date: time(10, $0)) }
        let routine = routine(meals: 2, events)

        #expect(routine.caution(logging: .meal, at: time(10, 21), calendar: calendar) == .fullyFed(count: 2, last: dinner))
        #expect(routine.caution(logging: .walk, at: time(10, 21), calendar: calendar) == nil)
        #expect(routine.caution(logging: .meal, at: time(11, 7), calendar: calendar) == nil)
    }

    @Test func anEntryDoesNotClashWithItself() {
        let breakfast = CareEvent(kind: .meal, memberID: mom.id, date: time(10, 7))
        #expect(routine(meals: 1, [breakfast]).caution(
            logging: .meal, at: time(10, 7, 10), ignoring: breakfast.id, calendar: calendar) == nil)
    }

    // MARK: Merging

    @Test func theMostRecentEditWinsInEitherOrder() {
        let old = Member(id: mom.id, name: "Mom", colorIndex: 0, modifiedAt: time(10, 8))
        let new = Member(id: mom.id, name: "Mamá", colorIndex: 3, modifiedAt: time(10, 9))

        var first = Routine()
        let adopted = [first.merge(.member(old)), first.merge(.member(new))]
        var second = Routine()
        let adoptedReversed = [second.merge(.member(new)), second.merge(.member(old))]

        #expect(adopted == [true, true])
        #expect(adoptedReversed == [true, false])
        #expect(first == second)
        #expect(first.members == [new])
    }

    @Test func everyKeySurvivesTheTripThroughItsName() {
        let routine = routine([CareEvent(kind: .walk, memberID: mom.id, date: time(10, 7))])
        #expect(routine.allKeys.count == 4)
        for key in routine.allKeys {
            #expect(RecordKey(name: key.name) == key)
            #expect(routine.record(for: key)?.key == key)
        }
        #expect(RecordKey(name: "event-nonsense") == nil)
        #expect(RecordKey(name: "cloudkit.zoneshare") == nil)
    }

    // MARK: Elapsed time

    @Test func elapsedTextWording() {
        let now = time(10, 12)
        let expected: [(TimeInterval, String)] = [
            (-90, "just now"), (59, "just now"), (60, "1 min ago"), (59 * 60, "59 min ago"),
            (60 * 60, "1 hr ago"), (200 * 60, "3 hr 20 min ago"), (24 * 3600 - 1, "23 hr 59 min ago"),
            (24 * 3600, "1 day ago"), (49 * 3600, "2 days ago"),
        ]
        for (seconds, text) in expected {
            #expect(elapsedText(since: now.addingTimeInterval(-seconds), now: now) == text)
        }
    }
}
