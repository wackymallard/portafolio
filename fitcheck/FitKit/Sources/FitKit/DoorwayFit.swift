import Foundation

/// How a piece is held while it goes through a doorway.
public struct Pose: Hashable, Sendable {
    /// The side of the piece that points up.
    public var up: Axis
    /// The side that spans the doorway from left to right.
    public var across: Axis
    /// Tipped so its diagonal depth spans the doorway.
    public var isTipped = false

    public init(up: Axis, across: Axis, isTipped: Bool = false) {
        self.up = up
        self.across = across
        self.isTipped = isTipped
    }
}

/// Carries a piece straight through a rectangular opening.
///
/// The piece is treated as a solid box, so "fits" can be trusted. The one exception is a sofa
/// or chair with a known diagonal depth, which can be tipped back to pass through a narrower door.
public struct DoorwayFit: Hashable, Sendable {
    public enum Problem: Hashable, Sendable {
        case tooNarrow(by: Double)
        case tooLow(by: Double)
    }

    public let doorWidth: Double
    public let doorHeight: Double
    public let pose: Pose
    /// The space the piece takes up in the doorway when held in `pose`.
    public let across: Double
    public let up: Double
    public let problem: Problem?
    private var tippedSide: TippedSide?

    private struct TippedSide: Hashable, Sendable {
        var depth, height, diagonal: Double
    }

    public var room: Double {
        switch problem {
        case .tooNarrow(let by), .tooLow(let by): -by
        case nil: settled(min(doorWidth - across, doorHeight - up))
        }
    }

    public init(
        size: Dimensions,
        doorWidth: Double,
        doorHeight: Double,
        diagonalDepth: Double? = nil,
        staysUpright: Bool = false
    ) {
        self.doorWidth = doorWidth
        self.doorHeight = doorHeight

        let options = Self.options(size: size, diagonalDepth: diagonalDepth, staysUpright: staysUpright)
        let passing = options.filter {
            settled(doorWidth - $0.across) >= 0 && settled(doorHeight - $0.up) >= 0
        }

        if let best = easiest(passing, room: { min(doorWidth - $0.across, doorHeight - $0.up) }) {
            (pose, across, up) = best
            problem = nil
        } else if let slimmest = options
            .filter({ settled(doorHeight - $0.up) >= 0 })
            .min(by: { $0.across < $1.across }) {
            // Low enough, so width is what stops it.
            (pose, across, up) = slimmest
            problem = .tooNarrow(by: slimmest.across - doorWidth)
        } else {
            let lowest = options.min { ($0.up, $0.across) < ($1.up, $1.across) }!
            (pose, across, up) = lowest
            problem = .tooLow(by: lowest.up - doorHeight)
        }
        if pose.isTipped, let diagonalDepth {
            tippedSide = TippedSide(depth: size.depth, height: size.height, diagonal: diagonalDepth)
        }
    }

    typealias Option = (pose: Pose, across: Double, up: Double)

    /// Every way to hold the piece, easiest first.
    static func options(size: Dimensions, diagonalDepth: Double?, staysUpright: Bool) -> [Option] {
        let sides: [Axis] = staysUpright ? [.height] : [.height, .depth, .width]
        var options: [Option] = sides.flatMap { up in
            up.others
                .sorted { size[$0] < size[$1] }
                .map { (Pose(up: up, across: $0), size[$0], size[up]) }
        }
        if !staysUpright, let tipped = tipped(size: size, diagonalDepth: diagonalDepth) {
            options.append(tipped)
        }
        return options
    }

    /// The outline seen through the doorway of a piece that's tipped back, starting from the
    /// doorway's left side and the floor. Nil when it isn't tipped.
    public var tippedCorners: [(x: Double, y: Double)]? {
        guard pose.isTipped, let side = tippedSide else { return nil }
        let cosine = side.diagonal / side.height
        let sine = (1 - cosine * cosine).squareRoot()
        // Where the slope from the top of the back comes out, at the front of the arms.
        let front = max(0, side.height - side.depth * sine / cosine)
        // From the side, with the back bottom edge at 0,0 and the back going up.
        let corners: [(Double, Double)] = [(0, 0), (side.depth, 0), (side.depth, front), (0, side.height)]
        return corners.map { depth, height in
            (x: depth * sine + height * cosine, y: depth * cosine - height * sine + side.height * sine)
        }
    }

    /// Tipped back, a sofa's sloping front runs up one side of the doorway and its back
    /// bottom edge touches the other, so only the diagonal depth has to fit the width.
    private static func tipped(size: Dimensions, diagonalDepth: Double?) -> Option? {
        guard let diagonalDepth, diagonalDepth > 0, diagonalDepth < size.height else { return nil }
        let cosine = diagonalDepth / size.height
        let sine = (1 - cosine * cosine).squareRoot()
        return (
            Pose(up: .depth, across: .height, isTipped: true),
            // Tipped this far, the front bottom edge can stick out past the diagonal.
            max(diagonalDepth, size.depth * sine),
            size.depth * cosine + size.height * sine
        )
    }
}
