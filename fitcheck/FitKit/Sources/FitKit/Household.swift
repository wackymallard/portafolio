import Foundation

/// Something a piece has to get through on its way in.
public struct Opening: Identifiable, Codable, Hashable, Sendable {
    public enum Shape: Codable, Hashable, Sendable {
        case doorway(width: Double, height: Double)
        case turn(before: Double, after: Double, ceiling: Double)
    }

    public var id: UUID
    public var name: String
    public var shape: Shape

    public init(id: UUID = UUID(), name: String, shape: Shape) {
        self.id = id
        self.name = name
        self.shape = shape
    }
}

/// A place in the home where furniture could go.
public struct Spot: Identifiable, Codable, Hashable, Sendable {
    public var id: UUID
    public var name: String
    public var width: Double
    /// Nil means there's no limit.
    public var depth: Double?
    public var height: Double?
    /// Openings that aren't on the way here. Kept as exceptions so that a door added later
    /// is checked until someone says it doesn't matter.
    public var skippedOpenings: Set<UUID>

    public init(
        id: UUID = UUID(), name: String, width: Double, depth: Double? = nil, height: Double? = nil,
        skippedOpenings: Set<UUID> = []
    ) {
        self.id = id
        self.name = name
        self.width = width
        self.depth = depth
        self.height = height
        self.skippedOpenings = skippedOpenings
    }
}

/// A piece of furniture someone is thinking of buying.
public struct Piece: Identifiable, Codable, Hashable, Sendable {
    public enum Kind: String, Codable, CaseIterable, Sendable {
        case sofa, chair, bed, table, cabinet, shelf, fridge, washer, tv, other
    }

    public var id: UUID
    public var name: String
    public var kind: Kind
    public var size: Dimensions
    /// How much height comes off with the legs.
    public var removableLegs: Double?
    /// Only used for sofas and chairs.
    public var diagonalDepth: Double?
    public var staysUpright: Bool
    /// Comes in boxes and is put together in the room.
    public var isFlatPack: Bool
    public var spotID: UUID?

    public init(
        id: UUID = UUID(), name: String, kind: Kind, size: Dimensions, removableLegs: Double? = nil,
        diagonalDepth: Double? = nil, staysUpright: Bool = false, isFlatPack: Bool = false,
        spotID: UUID? = nil
    ) {
        self.id = id
        self.name = name
        self.kind = kind
        self.size = size
        self.removableLegs = removableLegs
        self.diagonalDepth = diagonalDepth
        self.staysUpright = staysUpright
        self.isFlatPack = isFlatPack
        self.spotID = spotID
    }

    /// The size on the way in, with the legs off.
    public var carriedSize: Dimensions {
        var size = size
        size.height -= removableLegs ?? 0
        return size
    }
}

extension Piece.Kind {
    public var hasDiagonalDepth: Bool { self == .sofa || self == .chair }
    public var usuallyStaysUpright: Bool { self == .fridge || self == .washer }

    /// Whether it still makes sense with its side to the wall.
    var canStandSideways: Bool {
        switch self {
        case .chair, .bed, .table, .other: true
        case .sofa, .cabinet, .shelf, .fridge, .washer, .tv: false
        }
    }
}

/// Everything the app saves.
public struct Household: Codable, Hashable, Sendable {
    public var openings: [Opening]
    public var spots: [Spot]
    public var pieces: [Piece]

    public init(openings: [Opening] = [], spots: [Spot] = [], pieces: [Piece] = []) {
        self.openings = openings
        self.spots = spots
        self.pieces = pieces
    }

    public func spot(for piece: Piece) -> Spot? {
        spots.first { $0.id == piece.spotID }
    }

    public mutating func save(_ opening: Opening) { Self.save(opening, in: &openings) }
    public mutating func save(_ spot: Spot) { Self.save(spot, in: &spots) }
    public mutating func save(_ piece: Piece) { Self.save(piece, in: &pieces) }

    public mutating func removeOpening(_ id: UUID) {
        openings.removeAll { $0.id == id }
        for index in spots.indices {
            spots[index].skippedOpenings.remove(id)
        }
    }

    public mutating func removeSpot(_ id: UUID) {
        spots.removeAll { $0.id == id }
        for index in pieces.indices where pieces[index].spotID == id {
            pieces[index].spotID = nil
        }
    }

    public mutating func removePiece(_ id: UUID) {
        pieces.removeAll { $0.id == id }
    }

    private static func save<Item: Identifiable>(_ item: Item, in items: inout [Item]) {
        if let index = items.firstIndex(where: { $0.id == item.id }) {
            items[index] = item
        } else {
            items.append(item)
        }
    }
}
