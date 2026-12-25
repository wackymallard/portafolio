import Foundation

/// Takes a piece around a right-angle turn in a hallway.
public struct TurnFit: Hashable, Sendable {
    public let before: Double
    public let after: Double
    public let ceiling: Double
    /// The side of the piece that points up.
    public let up: Axis
    /// The piece's footprint, long side first.
    public let length: Double
    public let thickness: Double
    /// Where the turn is tightest, measured from the hallway the piece comes along.
    /// Nil when the piece can slide around without being turned.
    public let angle: Double?
    /// What each hallway could lose before the piece stops fitting.
    /// Negative when that much is missing from both.
    public let hallRoom: Double
    public let ceilingRoom: Double
    /// Set when the piece goes around standing on its longest side.
    public let standUp: StandUpFit?

    public var room: Double { min(hallRoom, ceilingRoom) }

    public init(
        size: Dimensions,
        before: Double,
        after: Double,
        ceiling: Double,
        staysUpright: Bool = false
    ) {
        struct Option {
            let up: Axis
            let length: Double
            let thickness: Double
            let turn: (room: Double, angle: Double?)
            let standUp: StandUpFit?
            let ceilingRoom: Double
            var room: Double { min(turn.room, ceilingRoom) }
        }

        let sides: [Axis] = staysUpright ? [.height] : [.height, .depth, .width]
        let options = sides.map { up in
            let footprint = up.others.map { size[$0] }
            let length = footprint.max()!
            let thickness = footprint.min()!
            // Standing a piece on its longest side swings it past its own diagonal.
            let standUp = !staysUpright && size[up] > length
                ? StandUpFit(height: size[up], base: thickness, ceiling: ceiling) : nil
            return Option(
                up: up,
                length: length,
                thickness: thickness,
                turn: Self.tightest(length: length, thickness: thickness, before: before, after: after),
                standUp: standUp,
                ceilingRoom: standUp?.room ?? settled(ceiling - size[up])
            )
        }
        let best = easiest(options, room: \.room)!

        self.before = before
        self.after = after
        self.ceiling = ceiling
        up = best.up
        length = best.length
        thickness = best.thickness
        angle = best.turn.angle
        hallRoom = best.turn.room
        ceilingRoom = best.ceilingRoom
        standUp = best.standUp
    }

    static func tightest(
        length: Double, thickness: Double, before: Double, after: Double
    ) -> (room: Double, angle: Double?) {
        // Without turning: along one hallway lengthways, then sideways down the other.
        let sliding = max(
            min(before - thickness, after - length),
            min(before - length, after - thickness)
        )

        // Turning: both outer corners slide along the outside walls while the inside corner
        // of the hallway has to stay clear. This is the room left at one angle when both
        // hallways are narrowed equally.
        func room(at angle: Double) -> Double {
            let (s, c) = (sin(angle), cos(angle))
            return (before * c + after * s - thickness - length * s * c) / (s + c)
        }
        let steps = 180
        let step = Double.pi / 2 / Double(steps)
        let worst = (0...steps).min { room(at: Double($0) * step) < room(at: Double($1) * step) }!
        var low = max(0, Double(worst - 1) * step)
        var high = min(.pi / 2, Double(worst + 1) * step)
        for _ in 0..<40 {
            let third = (high - low) / 3
            if room(at: low + third) < room(at: high - third) {
                high -= third
            } else {
                low += third
            }
        }
        let angle = (low + high) / 2
        let turning = room(at: angle)

        return sliding >= turning ? (settled(sliding), nil) : (settled(turning), angle)
    }
}
