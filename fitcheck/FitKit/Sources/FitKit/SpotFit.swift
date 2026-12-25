/// Puts a piece where it's going to live.
public struct SpotFit: Hashable, Sendable {
    public let spotWidth: Double
    /// Nil means there's no limit.
    public let spotDepth: Double?
    public let spotHeight: Double?
    /// The piece as it stands in the spot, with width and depth swapped when it's turned.
    public let size: Dimensions
    public let isTurned: Bool

    public var widthRoom: Double { settled(spotWidth - size.width) }
    public var depthRoom: Double? { spotDepth.map { settled($0 - size.depth) } }
    public var heightRoom: Double? { spotHeight.map { settled($0 - size.height) } }

    public var room: Double {
        [widthRoom, depthRoom, heightRoom].compactMap { $0 }.min()!
    }

    /// The direction with the least room.
    public var tightest: Axis {
        let rooms: [(Axis, Double?)] = [(.width, widthRoom), (.depth, depthRoom), (.height, heightRoom)]
        return rooms.first { $0.1 == room }!.0
    }

    /// - Parameter canTurn: whether the piece could sensibly face sideways. A table can, a sofa against a wall can't.
    public init(
        size: Dimensions, spotWidth: Double, spotDepth: Double?, spotHeight: Double?, canTurn: Bool = false
    ) {
        func placed(_ size: Dimensions, turned: Bool) -> SpotFit {
            SpotFit(
                spotWidth: spotWidth, spotDepth: spotDepth, spotHeight: spotHeight,
                size: size, isTurned: turned
            )
        }
        let facing = placed(size, turned: false)
        let turned = placed(
            Dimensions(width: size.depth, depth: size.width, height: size.height), turned: true
        )
        // Without a depth limit, turning would make any piece fit by sticking out into the room.
        let needsTurning = canTurn && spotDepth != nil && facing.room < 0 && turned.room >= 0
        self = needsTurning ? turned : facing
    }

    private init(
        spotWidth: Double, spotDepth: Double?, spotHeight: Double?, size: Dimensions, isTurned: Bool
    ) {
        self.spotWidth = spotWidth
        self.spotDepth = spotDepth
        self.spotHeight = spotHeight
        self.size = size
        self.isTurned = isTurned
    }
}
