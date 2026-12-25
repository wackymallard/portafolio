/// Stands a tall piece up after it came in lying down.
///
/// On the way up it's as tall as its diagonal, which is how a wardrobe that's shorter
/// than the ceiling can still get stuck.
public struct StandUpFit: Hashable, Sendable {
    public let height: Double
    /// The shorter side of the base, which it pivots on.
    public let base: Double
    public let ceiling: Double

    public var needed: Double { hypotenuse(height, base) }
    public var room: Double { settled(ceiling - needed) }

    public init(size: Dimensions, ceiling: Double) {
        height = size.height
        base = min(size.width, size.depth)
        self.ceiling = ceiling
    }

    static func heightNeeded(for size: Dimensions) -> Double {
        StandUpFit(size: size, ceiling: 0).needed
    }
}
