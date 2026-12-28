import Foundation
import RoundKit
import Testing

struct WorkoutTests {
    private let start = Date(timeIntervalSinceReferenceDate: 820_000_000.37)

    private func workout(roundsEndingAt ends: TimeInterval...) -> Workout {
        var workout = Workout(startedAt: start)
        for end in ends { workout.countRound(at: start + end) }
        return workout
    }

    // MARK: Splits

    @Test func eachTapRecordsASplitAndARunningTotal() {
        let rounds = workout(roundsEndingAt: 118, 241, 360).rounds
        #expect(rounds.map(\.number) == [1, 2, 3])
        #expect(rounds.map(\.split) == [118, 123, 119])
        #expect(rounds.map(\.total) == [118, 241, 360])
    }

    @Test func splitsAddUpToTheTotalDespiteFractions() {
        let workout = workout(roundsEndingAt: 60.9, 121.8, 182.7, 243.6)
        #expect(workout.rounds.map(\.split).reduce(0, +) == workout.timeOfLastRound)
        #expect(workout.timeOfLastRound == 243)
    }

    @Test func wholeSecondsAreNotLostToRounding() {
        let workout = Workout(startedAt: start)
        for second in 0...7200 {
            #expect(workout.elapsed(at: start + Double(second)) == second)
        }
    }

    @Test func currentRoundRunsFromTheLastTap() {
        let workout = workout(roundsEndingAt: 100)
        #expect(workout.elapsed(at: start + 130) == 130)
        #expect(workout.currentRound(at: start + 130) == 30)
    }

    @Test func currentRoundIsNeverNegative() {
        // The screen can redraw with a moment from just before the tap.
        #expect(workout(roundsEndingAt: 100.4).currentRound(at: start + 99) == 0)
    }

    // MARK: Taps

    @Test func aDoubleTapCountsOnce() {
        var workout = workout(roundsEndingAt: 60)
        let bounce = workout.countRound(at: start + 60.3)
        #expect(!bounce)
        #expect(workout.rounds.count == 1)
        let nextRound = workout.countRound(at: start + 61)
        #expect(nextRound)
        #expect(workout.rounds.count == 2)
    }

    @Test func doubleTappingStartDoesNotCountARound() {
        var workout = Workout(startedAt: start)
        workout.countRound(at: start + 0.2)
        #expect(workout.rounds.isEmpty)
    }

    @Test func undoGivesTheTimeBackToTheRoundInProgress() {
        var workout = workout(roundsEndingAt: 100, 110)
        workout.undoRound()
        #expect(workout.rounds.count == 1)
        #expect(workout.currentRound(at: start + 130) == 30)
        workout.countRound(at: start + 200)
        #expect(workout.rounds.map(\.split) == [100, 100])
    }

    @Test func undoWithNoRoundsDoesNothing() {
        var workout = Workout(startedAt: start)
        workout.undoRound()
        #expect(workout.rounds.isEmpty)
    }

    @Test func roundsStillCountWhenThePhonesClockIsSetBack() {
        var workout = workout(roundsEndingAt: 100)
        workout.countRound(at: start - 3600)
        #expect(workout.rounds.map(\.split) == [100, 0])
        #expect(workout.elapsed(at: start - 3600) == 0)
    }

    // MARK: Finishing

    @Test func finishingStopsTheClockAndIgnoresTaps() {
        var workout = workout(roundsEndingAt: 100, 200)
        workout.finish(at: start + 243)
        #expect(workout.elapsed(at: start + 9999) == 243)
        #expect(workout.unfinishedRound == 43)
        workout.countRound(at: start + 300)
        workout.undoRound()
        #expect(workout.rounds.count == 2)
    }

    @Test func theScoreEndsAtTheLastRoundNotAtFinish() {
        var workout = workout(roundsEndingAt: 100, 200)
        workout.finish(at: start + 204)
        #expect(workout.timeOfLastRound == 200)
    }

    @Test func resumingCarriesOnAsIfNeverStopped() {
        var workout = workout(roundsEndingAt: 100)
        workout.finish(at: start + 110)
        workout.resume()
        #expect(workout.unfinishedRound == 0)
        workout.countRound(at: start + 190)
        #expect(workout.rounds.map(\.split) == [100, 90])
    }

    // MARK: Summary

    @Test func averageIsRoundedToTheNearestSecond() {
        #expect(workout(roundsEndingAt: 100, 201).averageSplit == 101)
        #expect(Workout(startedAt: start).averageSplit == nil)
    }

    @Test func fastestRoundNeedsASlowerOneToBeat() {
        #expect(workout(roundsEndingAt: 100, 190, 300).fastestRound?.number == 2)
        #expect(workout(roundsEndingAt: 100, 190, 280).fastestRound?.number == 2)
        #expect(workout(roundsEndingAt: 100).fastestRound == nil)
        #expect(workout(roundsEndingAt: 100, 200).fastestRound == nil)
    }
}

struct ClockTextTests {
    @Test(arguments: [(0, "0:00"), (7, "0:07"), (60, "1:00"), (761, "12:41"), (3599, "59:59"), (3729, "1:02:09")])
    func showsTimesLikeAGymClock(seconds: Int, text: String) {
        #expect(seconds.clockText == text)
    }

    @Test(arguments: [
        (0, "0 seconds"), (1, "1 second"), (60, "1 minute"), (125, "2 minutes 5 seconds"),
        (3729, "1 hour 2 minutes 9 seconds"),
    ])
    func spellsTimesOutForVoiceOver(seconds: Int, text: String) {
        #expect(seconds.spokenTime == text)
    }
}
