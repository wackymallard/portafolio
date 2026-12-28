import Foundation
import Testing

@testable import SlotKit

@Suite struct SlotFinderTests {
    @Test func anEmptyDayIsOpenFromStartToFinish() {
        let day = find().first
        #expect(clock(day) == ["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"])
    }

    @Test func eventsTakeOutTheTimesTheyTouch() {
        let day = find(event("2027-01-04 10:00", "2027-01-04 11:00"), event("2027-01-04 13:15", "2027-01-04 13:45")).first
        #expect(clock(day) == ["9:00", "11:00", "12:00", "14:00", "15:00", "16:00"])
    }

    @Test func aTimeMustFitBeforeTheNextEvent() {
        let long = preferences { $0.length = 90 }
        let day = find(event("2027-01-04 10:00", "2027-01-04 15:30"), with: long).first
        #expect(clock(day) == ["15:30"])
    }

    @Test func overlappingNestedAndUnsortedEvents() {
        let day = find(
            event("2027-01-04 14:00", "2027-01-04 15:00"),
            event("2027-01-04 09:30", "2027-01-04 13:00"),
            event("2027-01-04 10:00", "2027-01-04 10:30"),
            event("2027-01-04 12:00", "2027-01-04 14:30")
        ).first
        #expect(clock(day) == ["15:00", "16:00"])
    }

    @Test func eventsThatStartBeforeOrEndAfterTheWorkingDay() {
        let day = find(
            event("2027-01-03 22:00", "2027-01-04 10:00"), event("2027-01-04 16:30", "2027-01-05 02:00")
        ).first
        #expect(clock(day) == ["10:00", "11:00", "12:00", "13:00", "14:00", "15:00"])
    }

    @Test func aTripOverSeveralDaysBlocksThemAll() {
        let days = find(event("2027-01-04 12:00", "2027-01-06 12:00"), with: preferences { $0.daysAhead = 4 })
        #expect(days.map { clock($0) } == [
            ["9:00", "10:00", "11:00"], [], ["12:00", "13:00", "14:00", "15:00", "16:00"],
            ["9:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00"],
        ])
    }

    @Test func timesStartOnTheChosenPartOfTheHour() {
        let meeting = event("2027-01-04 09:00", "2027-01-04 14:10")
        #expect(clock(find(meeting, with: preferences { $0.startEvery = 60 }).first) == ["15:00", "16:00"])
        #expect(clock(find(meeting, with: preferences { $0.startEvery = 30 }).first) == ["14:30", "15:30"])
        #expect(clock(find(meeting, with: preferences { $0.startEvery = 15 }).first) == ["14:15", "15:15"])
    }

    @Test func gapIsKeptAroundEventsAndBetweenOfferedTimes() {
        let spaced = preferences { $0.gap = 30 }
        let day = find(event("2027-01-04 12:00", "2027-01-04 13:00"), with: spaced).first
        // Until 11:30, then from 1:30. The next one is an hour and a half later.
        #expect(clock(day) == ["9:00", "10:30", "13:30", "15:00"])
    }

    @Test func offeredTimesNeverOverlap() {
        for length in [15, 30, 45, 60, 90, 120] {
            for step in [15, 30, 60] {
                let openings = find(with: preferences { $0.length = length; $0.startEvery = step }).first!.openings
                #expect(!openings.isEmpty)
                for (one, next) in zip(openings, openings.dropFirst()) { #expect(one.end <= next.start) }
            }
        }
    }

    @Test func noticeCountsFromNow() {
        let withNotice = preferences { $0.notice = 120 }
        #expect(clock(find(with: withNotice, now: at("2027-01-04 11:05")).first) == ["14:00", "15:00", "16:00"])
        #expect(clock(find(with: withNotice, now: at("2027-01-04 15:30")).first) == [])
    }

    @Test func todaysTimesDontShiftAsTimePasses() {
        let withNotice = preferences { $0.notice = 60 }
        let meeting = event("2027-01-04 09:00", "2027-01-04 09:30")
        #expect(clock(find(meeting, with: withNotice, now: at("2027-01-04 11:00")).first) == ["12:30", "13:30", "14:30", "15:30"])
        #expect(clock(find(meeting, with: withNotice, now: at("2027-01-04 11:59")).first) == ["13:30", "14:30", "15:30"])

        let ranges = preferences { $0.notice = 60; $0.style = .ranges }
        #expect(clock(find(with: ranges, now: at("2027-01-04 11:10")).first, ranges: true) == ["12:30-17:00"])
    }

    @Test func noticeCanReachIntoTheNextDay() {
        let days = find(with: preferences { $0.notice = 24 * 60; $0.daysAhead = 2 }, now: at("2027-01-04 15:00"))
        #expect(days.map { clock($0) } == [[], ["15:00", "16:00"]])
    }

    @Test func daysOffAreLeftOut() {
        let days = find(with: preferences { $0.daysAhead = 7 }, from: at("2027-01-08 15:00"))
        #expect(days.map { newYork.component(.day, from: $0.date) } == [8, 11, 12, 13, 14])
    }

    @Test func freeAndIgnoredEventsDontCount() {
        let day = find(
            event("2027-01-04 09:00", "2027-01-04 12:00", busy: false),
            event("2027-01-04 12:00", "2027-01-04 17:00", calendar: "sports"),
            with: preferences { $0.ignoredCalendars = ["sports"] }
        ).first
        #expect(day?.openings.count == 8)
    }

    @Test func allDayEventsBlockTheDayOnlyWhenBusyAndAreAlwaysNamed() {
        let days = find(
            event("2027-01-04 00:00", "2027-01-05 00:00", title: "Off site", allDay: true),
            event("2027-01-05 00:00", "2027-01-06 00:00", title: "Mom's birthday", allDay: true, busy: false),
            event("2027-01-05 00:00", "2027-01-06 00:00", title: "Mom's birthday", calendar: "family", allDay: true, busy: false),
            with: preferences { $0.daysAhead = 3; $0.gap = 60 })
        #expect(days.map(\.openings.isEmpty) == [true, false, false])
        #expect(days.map(\.allDayEvents) == [["Off site"], ["Mom's birthday"], []])
        // The gap is for getting between appointments, so it doesn't spill out of an all-day event.
        #expect(clock(days[1]).first == "9:00")
    }

    @Test func workingPastMidnight() {
        var night = preferences { $0.length = 120 }
        night.week[1] = WorkDay(start: 20 * 60, end: 2 * 60)
        #expect(clock(find(event("2027-01-04 22:00", "2027-01-04 23:30"), with: night).first) == ["20:00", "23:30"])

        night.week[1] = WorkDay(start: 20 * 60, end: 0)
        #expect(clock(find(with: night).first) == ["20:00", "22:00"])
    }

    @Test func hoursStayPutWhenTheClocksChange() {
        var sunday = preferences()
        sunday.week[0] = WorkDay(start: 60, end: 5 * 60)
        // 2 AM doesn't exist that night, so four hours on the clock are three real ones.
        #expect(clock(find(with: sunday, from: at("2027-03-14 00:00")).first) == ["1:00", "3:00", "4:00"])
        #expect(clock(find(from: at("2027-03-15 00:00"), now: at("2027-03-13 12:00")).first).first == "9:00")
    }

    @Test func rangesAreTheFreeTimeThatFitsAnAppointment() {
        let day = find(
            event("2027-01-04 10:00", "2027-01-04 10:40"),
            event("2027-01-04 11:30", "2027-01-04 13:20"),
            with: preferences { $0.style = .ranges }
        ).first
        // 10:40 to 11:30 is too short, and 1:20 is tidied up to 1:30.
        #expect(clock(day, ranges: true) == ["9:00-10:00", "13:30-17:00"])
    }

    @Test func suggestionsAreSpreadOverTheDay() {
        func suggested(_ count: Int) -> [String] {
            let finder = SlotFinder(preferences: preferences { $0.timesPerDay = count }, calendar: newYork)
            var day = find().first!
            day.openings = finder.suggestions(for: day)
            return clock(day)
        }
        #expect(suggested(1) == ["9:00"])
        #expect(suggested(2) == ["9:00", "16:00"])
        #expect(suggested(3) == ["9:00", "13:00", "16:00"])
        #expect(suggested(5) == ["9:00", "11:00", "13:00", "14:00", "16:00"])
        #expect(suggested(0).count == 8)
        #expect(suggested(20).count == 8)
    }
}
