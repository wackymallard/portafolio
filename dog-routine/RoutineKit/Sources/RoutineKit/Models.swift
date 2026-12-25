import Foundation

/// The two things the family keeps track of.
public enum CareKind: String, Codable, CaseIterable, Identifiable, Sendable {
    case meal
    case walk

    public var id: Self { self }

    /// Doing this again so soon probably means two people didn't know about each other.
    public var repeatWindow: TimeInterval {
        switch self {
        case .meal: 3 * 60 * 60
        case .walk: 60 * 60
        }
    }
}

public struct Dog: Codable, Hashable, Sendable {
    public var name: String
    public var mealsPerDay: Int
    public var walksPerDay: Int
    public var modifiedAt: Date

    public init(name: String, mealsPerDay: Int = 2, walksPerDay: Int = 3, modifiedAt: Date = .now) {
        self.name = name
        self.mealsPerDay = mealsPerDay
        self.walksPerDay = walksPerDay
        self.modifiedAt = modifiedAt
    }

    public func dailyGoal(for kind: CareKind) -> Int {
        switch kind {
        case .meal: mealsPerDay
        case .walk: walksPerDay
        }
    }
}

public struct Member: Codable, Hashable, Identifiable, Sendable {
    public let id: UUID
    public var name: String
    /// Position in the app's avatar palette.
    public var colorIndex: Int
    /// People who leave are hidden rather than deleted, so old entries keep their name.
    public var isRemoved: Bool
    public var modifiedAt: Date

    public init(
        id: UUID = UUID(), name: String, colorIndex: Int, isRemoved: Bool = false, modifiedAt: Date = .now
    ) {
        self.id = id
        self.name = name
        self.colorIndex = colorIndex
        self.isRemoved = isRemoved
        self.modifiedAt = modifiedAt
    }
}

/// One meal or one walk.
public struct CareEvent: Codable, Hashable, Identifiable, Sendable {
    public let id: UUID
    public var kind: CareKind
    public var memberID: UUID
    public var date: Date
    public var modifiedAt: Date

    public init(id: UUID = UUID(), kind: CareKind, memberID: UUID, date: Date, modifiedAt: Date = .now) {
        self.id = id
        self.kind = kind
        self.memberID = memberID
        self.date = date
        self.modifiedAt = modifiedAt
    }
}
