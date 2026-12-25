import Foundation
import Testing
@testable import FitKit

/// Inches read better than millimetres here.
private func inches(_ value: Double) -> Double { value * 25.4 }
private func size(_ width: Double, _ depth: Double, _ height: Double) -> Dimensions {
    Dimensions(width: inches(width), depth: inches(depth), height: inches(height))
}
private func isClose(_ a: Double, _ b: Double, within tolerance: Double = 0.01) -> Bool {
    abs(a - b) <= tolerance
}

private let sofa = size(84, 38, 34)

@Suite struct DoorwayTests {
    private func door(
        _ width: Double, _ size: Dimensions, diagonal: Double? = nil, upright: Bool = false
    ) -> DoorwayFit {
        DoorwayFit(
            size: size, doorWidth: inches(width), doorHeight: inches(80),
            diagonalDepth: diagonal.map(inches), staysUpright: upright
        )
    }

    @Test func goesInUprightWhenThatIsComfortable() {
        let fit = door(42, sofa)
        #expect(fit.pose == Pose(up: .height, across: .depth))
        #expect(isClose(fit.room, inches(4)))
        #expect(Fit(room: fit.room) == .fits)
    }

    @Test func getsLaidOnItsBackThroughANarrowerDoor() {
        let fit = door(36, sofa)
        #expect(fit.pose == Pose(up: .depth, across: .height))
        #expect(isClose(fit.room, inches(2)))
        #expect(fit.problem == nil)
    }

    @Test func saysHowMuchIsMissing() {
        let fit = door(32, sofa)
        #expect(isClose(fit.room, inches(-2)))
        guard case .tooNarrow(let by) = fit.problem else { Issue.record("Expected too narrow"); return }
        #expect(isClose(by, inches(2)))
        #expect(isClose(fit.across, inches(34)))
    }

    @Test func diagonalDepthGetsASofaThroughWhenTheBoxWouldNot() {
        let fit = door(32, sofa, diagonal: 31)
        #expect(fit.pose.isTipped)
        #expect(isClose(fit.across, inches(31)))
        #expect(isClose(fit.room, inches(1)))
        #expect(fit.up > sofa.depth)
        #expect(fit.up < inches(80))
    }

    /// The drawing has to show the same width the answer is based on.
    @Test func theTippedOutlineFillsTheSpaceItIsSaidToTake() throws {
        let fit = door(32, sofa, diagonal: 31)
        let corners = try #require(fit.tippedCorners)
        #expect(isClose(corners.map { $0.x }.min()!, 0))
        #expect(isClose(corners.map { $0.x }.max()!, fit.across))
        #expect(isClose(corners.map { $0.y }.min()!, 0))
        #expect(isClose(corners.map { $0.y }.max()!, fit.up))
        #expect(door(36, sofa).tippedCorners == nil)
    }

    @Test func diagonalDepthThatIsNoHelpIsIgnored() {
        #expect(door(32, sofa, diagonal: 36) == door(32, sofa))
        #expect(door(36, sofa, diagonal: 31).pose == Pose(up: .depth, across: .height))
    }

    @Test func aFridgeIsNeverLaidDown() {
        let fridge = size(36, 35, 82)
        let upright = door(40, fridge, upright: true)
        guard case .tooLow(let by) = upright.problem else { Issue.record("Expected too low"); return }
        #expect(isClose(by, inches(2)))
        #expect(door(40, fridge).problem == nil)
        #expect(door(33, size(36, 35, 70), upright: true).problem != nil)
    }

    @Test func theExactSameSizeHasNoRoomButIsNotTooBig() {
        let fit = door(32, size(60, 32, 32.0))
        #expect(fit.room == 0)
        #expect(fit.problem == nil)
        #expect(Fit(room: fit.room) == .tight)
    }

    /// The two smallest sides are all that has to fit, whichever way they were typed in.
    @Test func agreesWithTheTwoSmallestSides() {
        let lengths = [10.0, 24, 31, 33, 47, 79, 81, 95]
        for w in lengths { for d in lengths { for h in lengths {
            let sides = [w, d, h].sorted()
            for doorWidth in [28.0, 32, 36] {
                let fits = sides[0] <= doorWidth && sides[1] <= 80
                #expect((door(doorWidth, size(w, d, h)).problem == nil) == fits, "\(w) \(d) \(h) in \(doorWidth)")
            }
        } } }
    }
}

@Suite struct TurnTests {
    private func turn(
        _ before: Double, _ after: Double, ceiling: Double = 96, _ size: Dimensions, upright: Bool = false
    ) -> TurnFit {
        TurnFit(
            size: size, before: inches(before), after: inches(after), ceiling: inches(ceiling),
            staysUpright: upright
        )
    }

    /// The longest pole that gets around a corner has a known formula: (a^⅔ + b^⅔)^(3/2).
    @Test(arguments: [(36.0, 36.0), (36, 48), (30, 60)])
    func matchesTheLadderProblem(before: Double, after: Double) {
        let longest = pow(pow(before, 2.0 / 3) + pow(after, 2.0 / 3), 1.5)
        let short = TurnFit.tightest(length: longest - 0.1, thickness: 0, before: before, after: after)
        let long = TurnFit.tightest(length: longest + 0.1, thickness: 0, before: before, after: after)
        #expect(short.room > 0)
        #expect(long.room < 0)
    }

    /// At 45° in equal hallways, a box of length L and thickness t needs a = L/(2√2) + t/√2.
    @Test func matchesTheBoxFormulaInEqualHallways() {
        let (length, thickness) = (84.0, 20.0)
        let needed = (length / 2 + thickness) / 2.0.squareRoot()
        let turn = TurnFit.tightest(length: length, thickness: thickness, before: needed, after: needed)
        #expect(isClose(turn.room, 0, within: 1e-6))
    }

    @Test func roomIsWhatBothHallwaysCouldLose() {
        let turn = TurnFit.tightest(length: 84, thickness: 20, before: 50, after: 56)
        let squeezed = TurnFit.tightest(
            length: 84, thickness: 20, before: 50 - turn.room, after: 56 - turn.room
        )
        #expect(turn.room > 0)
        #expect(isClose(squeezed.room, 0, within: 1e-6))
    }

    /// Pushes a box around the corner in small steps and looks for a wall in the way.
    @Test func agreesWithPushingABoxAround() {
        for length in stride(from: 30.0, through: 110, by: 8) {
            for thickness in stride(from: 10.0, through: min(length, 46), by: 6) {
                for (before, after) in [(36.0, 36.0), (36, 48), (44, 32)] {
                    let clearance = (0...9000).map { step -> Double in
                        let angle = Double(step) / 9000 * .pi / 2
                        let toCorner = before * cos(angle) + after * sin(angle)
                        return toCorner - length * sin(angle) * cos(angle) - thickness
                    }.min()!
                    let slides = (thickness <= before && length <= after) || (length <= before && thickness <= after)
                    let result = TurnFit.tightest(length: length, thickness: thickness, before: before, after: after)
                    guard abs(clearance) > 0.001 else { continue }
                    #expect((result.room >= 0) == (clearance >= 0 || slides), "\(length)×\(thickness) in \(before)/\(after)")
                }
            }
        }
    }

    @Test func aShortPieceSlidesAroundWithoutTurning() {
        let fit = turn(40, 40, size(36, 36, 30))
        #expect(fit.angle == nil)
        #expect(isClose(fit.hallRoom, inches(4)))
    }

    @Test func aSofaStandsOnEndWhenTheCeilingAllowsIt() {
        let high = turn(42, 42, ceiling: 96, sofa)
        #expect(high.up == .width)
        #expect(high.room > 0)
        // The sofa is 84 long but swings through about 90⅝ on its way up.
        let low = turn(42, 42, ceiling: 90, sofa)
        #expect(low.room < 0)
        #expect(low.standUp?.room == low.room)
    }

    @Test func aFridgeOnlyGoesAroundUpright() {
        let fit = turn(38, 38, size(36, 35, 70), upright: true)
        #expect(fit.up == .height)
        #expect(isClose(fit.hallRoom, inches(2)))
        #expect(isClose(fit.ceilingRoom, inches(26)))
    }
}

@Suite struct SpotTests {
    @Test func reportsTheTightestSide() {
        let fit = SpotFit(size: sofa, spotWidth: inches(90), spotDepth: inches(40), spotHeight: nil)
        #expect(fit.tightest == .depth)
        #expect(isClose(fit.room, inches(2)))
        #expect(fit.heightRoom == nil)
    }

    @Test func aTableCanBeTurnedIntoANook() {
        let table = size(60, 36, 30)
        let fit = SpotFit(
            size: table, spotWidth: inches(40), spotDepth: inches(70), spotHeight: nil, canTurn: true
        )
        #expect(fit.isTurned)
        #expect(isClose(fit.room, inches(4)))
    }

    @Test func turningNeedsAKnownDepth() {
        let fit = SpotFit(size: size(60, 36, 30), spotWidth: inches(40), spotDepth: nil, spotHeight: nil, canTurn: true)
        #expect(!fit.isTurned)
        #expect(isClose(fit.room, inches(-20)))
    }

    @Test func turningThatDoesNotHelpKeepsTheOriginalNumbers() {
        let fit = SpotFit(
            size: size(60, 50, 30), spotWidth: inches(40), spotDepth: inches(70), spotHeight: nil, canTurn: true
        )
        #expect(!fit.isTurned)
        #expect(isClose(fit.widthRoom, inches(-20)))
    }
}

@Suite struct ReportTests {
    private let front = Opening(name: "Front door", shape: .doorway(width: inches(36), height: inches(80)))
    private let bedroomDoor = Opening(name: "Bedroom door", shape: .doorway(width: inches(30), height: inches(80)))
    private let livingRoom = Spot(name: "Living room wall", width: inches(100), depth: inches(42))

    @Test func nothingToCheckGivesNoAnswer() {
        let report = Household().report(for: Piece(name: "Sofa", kind: .sofa, size: sofa))
        #expect(report.fit == nil)
        #expect(report.deciding == nil)
    }

    @Test func aDoorThatIsNotOnTheWayIsLeftOut() {
        var spot = livingRoom
        var home = Household(openings: [front, bedroomDoor], spots: [spot])
        let piece = Piece(name: "Sofa", kind: .sofa, size: sofa, spotID: spot.id)
        #expect(home.report(for: piece).fit == .wontFit)
        #expect(home.report(for: piece).deciding?.place == "Bedroom door")

        spot.skippedOpenings = [bedroomDoor.id]
        home.save(spot)
        #expect(home.report(for: piece).fit == .fits)
    }

    @Test func aNewDoorIsCheckedForExistingSpots() {
        var home = Household(openings: [front], spots: [livingRoom])
        let piece = Piece(name: "Sofa", kind: .sofa, size: sofa, spotID: livingRoom.id)
        home.save(bedroomDoor)
        #expect(home.report(for: piece).checks.map(\.place) == ["Front door", "Bedroom door", "Living room wall"])
    }

    @Test func legsComeOffForTheDoorButNotInTheSpot() {
        let spot = Spot(name: "Under the window", width: inches(100), height: inches(33))
        let home = Household(openings: [front], spots: [spot])
        let piece = Piece(
            name: "Sofa", kind: .sofa, size: sofa, removableLegs: inches(4), spotID: spot.id
        )
        let checks = home.report(for: piece).checks
        #expect(isClose(checks[0].room, inches(6)))
        #expect(isClose(checks[1].room, inches(-1)))
    }

    @Test func flatPackSkipsTheDoors() {
        let home = Household(openings: [bedroomDoor], spots: [livingRoom])
        let piece = Piece(name: "Sofa", kind: .sofa, size: sofa, isFlatPack: true, spotID: livingRoom.id)
        #expect(home.report(for: piece).checks.map(\.id) == [.spot])
    }

    @Test func aWardrobeCanBeShorterThanTheCeilingAndStillNotStandUp() {
        let wardrobe = size(40, 24, 93)
        let spot = Spot(name: "Bedroom", width: inches(60), depth: inches(30), height: inches(94.5))
        let home = Household(openings: [front], spots: [spot])
        let report = home.report(for: Piece(name: "Wardrobe", kind: .cabinet, size: wardrobe, spotID: spot.id))
        #expect(report.checks.map(\.id) == [.opening(front.id), .standUp, .spot])
        #expect(report.checks.map(\.fit) == [.fits, .wontFit, .tight])
        #expect(report.deciding?.id == .standUp)
    }

    @Test func anUnknownCeilingIsMentioned() throws {
        let home = Household(openings: [front])
        let tall = Piece(name: "Wardrobe", kind: .cabinet, size: size(40, 24, 93))
        let height = try #require(home.report(for: tall).uncheckedStandUpHeight)
        #expect(isClose(height, inches(96.047), within: 0.1))
        let short = Piece(name: "Dresser", kind: .cabinet, size: size(40, 24, 50))
        #expect(home.report(for: short).uncheckedStandUpHeight == nil)
    }

    @Test func diagonalDepthOnlyCountsForSeats() {
        let home = Household(openings: [Opening(name: "Door", shape: .doorway(width: inches(32), height: inches(80)))])
        let seat = Piece(name: "Sofa", kind: .sofa, size: sofa, diagonalDepth: inches(31))
        let box = Piece(name: "Box", kind: .other, size: sofa, diagonalDepth: inches(31))
        #expect(home.report(for: seat).fit == .tight)
        #expect(home.report(for: box).fit == .wontFit)
    }

    @Test func removingASpotKeepsItsFurniture() {
        let piece = Piece(name: "Sofa", kind: .sofa, size: sofa, spotID: livingRoom.id)
        var home = Household(openings: [front], spots: [livingRoom], pieces: [piece])
        home.removeSpot(livingRoom.id)
        #expect(home.pieces.map(\.spotID) == [nil])
    }

    @Test func survivesBeingSaved() throws {
        let hall = Opening(name: "Hall", shape: .turn(before: inches(36), after: inches(40), ceiling: inches(96)))
        let spot = Spot(name: "Den", width: 1000, skippedOpenings: [hall.id])
        let home = Household(
            openings: [front, hall], spots: [spot],
            pieces: [Piece(name: "Sofa", kind: .sofa, size: sofa, spotID: spot.id)]
        )
        #expect(try JSONDecoder().decode(Household.self, from: JSONEncoder().encode(home)) == home)
    }
}
