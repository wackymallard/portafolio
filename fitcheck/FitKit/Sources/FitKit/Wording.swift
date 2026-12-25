/// Turns a report into plain sentences.
public struct Wording: Sendable {
    public let unit: LengthUnit

    public init(unit: LengthUnit) {
        self.unit = unit
    }

    // MARK: The answer

    /// Only says "It fits" once both the way in and the spot have been checked.
    /// Nil when there's nothing to check against yet.
    public func headline(_ report: Report) -> String? {
        switch report.fit {
        case .fits:
            if !report.checksSpot { return "It gets in" }
            return report.checksWayIn ? "It fits" : "It fits the spot"
        case .tight: return "Tight fit"
        case .wontFit: return "Won't fit"
        case nil: return nil
        }
    }

    /// One sentence on why.
    public func reason(_ check: Check) -> String {
        switch check.fit {
        case .fits:
            return "At least \(unit.spare(check.room)) to spare."
        case .tight:
            let moment = check.id == .standUp ? "while you stand it up" : "at \(check.place)"
            return "\(spare(check.room)) \(moment). Measure both again before you buy."
        case .wontFit:
            return problem(check)
        }
    }

    private func problem(_ check: Check) -> String {
        switch check.result {
        case .doorway(let fit):
            switch fit.problem {
            case .tooLow(let by):
                return "\(check.place) is \(unit.missing(by)) too low."
            case .tooNarrow(let by):
                return "\(check.place) is \(unit.missing(by)) too narrow."
            case nil:
                return ""
            }
        case .turn:
            return "It gets stuck at \(check.place)."
        case .standUp:
            return "It gets in lying down, but can't be stood up in \(check.place)."
        case .spot(let fit):
            return "It's \(overhang(fit)) for \(check.place)."
        }
    }

    /// "2 in too wide and 1 in too tall"
    private func overhang(_ fit: SpotFit) -> String {
        let sides: [(Double?, String)] = [
            (fit.widthRoom, "wide"), (fit.depthRoom, "deep"), (fit.heightRoom, "tall"),
        ]
        let parts = sides.compactMap { room, word -> String? in
            guard let room, room < 0 else { return nil }
            return "\(unit.missing(-room)) too \(word)"
        }
        return list(parts)
    }

    private func list(_ parts: [String]) -> String {
        guard let last = parts.last, parts.count > 1 else { return parts.first ?? "" }
        return parts.dropLast().joined(separator: ", ") + " and " + last
    }

    private func spare(_ room: Double) -> String {
        // Less than the smallest mark people can read.
        room < unit.millimeters / 8 ? "No room to spare" : "Only \(unit.spare(room)) to spare"
    }

    // MARK: Each check

    /// "4 in spare" or "2 in over"
    public func badge(_ check: Check) -> String {
        check.room < 0 ? "\(unit.missing(-check.room)) over" : "\(unit.spare(check.room)) spare"
    }

    /// How to make it work, or what it would take.
    public func detail(_ check: Check, for piece: Piece) -> String {
        switch check.result {
        case .doorway(let fit): doorway(fit, piece)
        case .turn(let fit): turn(fit, piece)
        case .standUp(let fit): standUp(fit)
        case .spot(let fit): spot(fit)
        }
    }

    private func doorway(_ fit: DoorwayFit, _ piece: Piece) -> String {
        switch fit.problem {
        case .tooNarrow:
            var text = "Needs a doorway at least \(unit.missing(fit.across)) wide."
            if piece.kind.hasDiagonalDepth {
                text += " This counts it as a solid box. Movers can sometimes hook one around the frame, so ask the store before you rule it out."
            }
            return text
        case .tooLow:
            return "Needs a doorway at least \(unit.missing(fit.up)) high."
        case nil:
            return "\(hold(fit.pose, piece)) It takes up \(unit.text(fit.across)) of the \(unit.text(fit.doorWidth)) width."
        }
    }

    private func hold(_ pose: Pose, _ piece: Piece) -> String {
        if pose.isTipped { return "Tip it back until the diagonal lines up with the doorway." }
        switch pose.up {
        case .height:
            let goesSideFirst = pose.across == .depth && piece.size.width > piece.size.depth
            return goesSideFirst ? "Carry it upright, side first." : "Carry it upright, straight in."
        case .depth:
            return "Lay it on its back."
        case .width:
            return piece.size.width > piece.size.height ? "Stand it on one end." : "Lay it on its side."
        }
    }

    private func turn(_ fit: TurnFit, _ piece: Piece) -> String {
        if fit.room < 0 {
            if fit.ceilingRoom < fit.hallRoom {
                let ceiling = "a ceiling at least \(unit.missing(fit.ceiling - fit.ceilingRoom)) high"
                return fit.standUp == nil
                    ? "Needs \(ceiling)."
                    : "It's too long to turn here lying down, and standing it on end needs \(ceiling)."
            }
            return "Both sides of the turn would have to be \(unit.missing(-fit.hallRoom)) wider."
        }
        switch fit.up {
        case .height: return "Goes around upright."
        case .depth: return "Goes around on its back."
        case .width:
            return piece.size.width > piece.size.height
                ? "Goes around standing on one end." : "Goes around on its side."
        }
    }

    private func standUp(_ fit: StandUpFit) -> String {
        "It's too tall to come in upright. While you stand it up it needs \(unit.missing(fit.needed)) of height, and there's \(unit.text(fit.ceiling))."
    }

    private func spot(_ fit: SpotFit) -> String {
        let sides: [(Double?, String)] = [
            (fit.widthRoom, "width"), (fit.depthRoom, "depth"), (fit.heightRoom, "height"),
        ]
        let left = sides.compactMap { room, word -> String? in
            guard let room, room >= 0 else { return nil }
            return "\(unit.spare(room)) of \(word)"
        }
        var text = left.isEmpty ? "" : "Leaves \(list(left))."
        if fit.isTurned { text = "Turn it sideways. " + text }
        return text
    }

    /// For a piece that has to come in lying down when nobody said how high the ceiling is.
    public func standUpNote(_ height: Double) -> String {
        "It's too tall to come in upright. Check that you have \(unit.missing(height)) of ceiling height to stand it up."
    }
}
