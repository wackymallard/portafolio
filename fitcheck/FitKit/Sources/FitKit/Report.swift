import Foundation

/// One thing that has to work for a piece to end up where it's going.
public struct Check: Identifiable, Hashable, Sendable {
    public enum ID: Hashable, Sendable {
        case opening(UUID), standUp, spot
    }

    public enum Result: Hashable, Sendable {
        case doorway(DoorwayFit)
        case turn(TurnFit)
        case standUp(StandUpFit)
        case spot(SpotFit)
    }

    public let id: ID
    /// The opening or spot being checked.
    public let place: String
    public let result: Result

    public var room: Double {
        switch result {
        case .doorway(let fit): fit.room
        case .turn(let fit): fit.room
        case .standUp(let fit): fit.room
        case .spot(let fit): fit.room
        }
    }

    public var fit: Fit { Fit(room: room) }
}

/// Everything there is to say about whether a piece fits.
public struct Report: Hashable, Sendable {
    /// In the order they happen: the way in, standing it up, then the spot.
    public let checks: [Check]
    /// The ceiling height it takes to stand the piece up, when it has to come in lying down
    /// and the ceiling isn't known.
    public let uncheckedStandUpHeight: Double?

    /// Nil when there's nothing to check against yet.
    public var fit: Fit? { checks.map(\.fit).min() }

    public var checksSpot: Bool { checks.contains { $0.id == .spot } }
    public var checksWayIn: Bool { checks.contains { $0.id != .spot } }

    /// The check that decides the answer. The first problem on the way in, or else the tightest squeeze.
    public var deciding: Check? {
        checks.first { $0.fit == .wontFit } ?? checks.min { $0.room < $1.room }
    }
}

extension Household {
    public func report(for piece: Piece) -> Report {
        let spot = spot(for: piece)
        var checks: [Check] = []
        var uncheckedStandUpHeight: Double?

        if !piece.isFlatPack {
            let route = openings.filter { spot?.skippedOpenings.contains($0.id) != true }
            checks += route.map { opening in
                Check(id: .opening(opening.id), place: opening.name, result: opening.check(piece))
            }

            // Only pieces too tall for a doorway have to come in lying down.
            let comesInLyingDown = !piece.staysUpright && route.contains { opening in
                guard case .doorway(_, let height) = opening.shape else { return false }
                return piece.carriedSize.height > height
            }
            if comesInLyingDown {
                if let spot, let ceiling = spot.height {
                    checks.append(Check(
                        id: .standUp, place: spot.name,
                        result: .standUp(StandUpFit(size: piece.carriedSize, ceiling: ceiling))
                    ))
                } else {
                    uncheckedStandUpHeight = StandUpFit.heightNeeded(for: piece.carriedSize)
                }
            }
        }

        if let spot {
            checks.append(Check(
                id: .spot, place: spot.name,
                result: .spot(SpotFit(
                    size: piece.size,
                    spotWidth: spot.width, spotDepth: spot.depth, spotHeight: spot.height,
                    canTurn: piece.kind.canStandSideways
                ))
            ))
        }
        return Report(checks: checks, uncheckedStandUpHeight: uncheckedStandUpHeight)
    }
}

extension Opening {
    func check(_ piece: Piece) -> Check.Result {
        switch shape {
        case .doorway(let width, let height):
            .doorway(DoorwayFit(
                size: piece.carriedSize, doorWidth: width, doorHeight: height,
                diagonalDepth: piece.kind.hasDiagonalDepth ? piece.diagonalDepth : nil,
                staysUpright: piece.staysUpright
            ))
        case .turn(let before, let after, let ceiling):
            .turn(TurnFit(
                size: piece.carriedSize, before: before, after: after, ceiling: ceiling,
                staysUpright: piece.staysUpright
            ))
        }
    }
}
