import Foundation

/// One piece of the routine, in the size that travels between phones.
public enum Record: Hashable, Sendable {
    case dog(Dog)
    case member(Member)
    case event(CareEvent)

    public var key: RecordKey {
        switch self {
        case .dog: .dog
        case .member(let member): .member(member.id)
        case .event(let event): .event(event.id)
        }
    }

    public var modifiedAt: Date {
        switch self {
        case .dog(let dog): dog.modifiedAt
        case .member(let member): member.modifiedAt
        case .event(let event): event.modifiedAt
        }
    }
}

public enum RecordKey: Hashable, Sendable {
    case dog
    case member(UUID)
    case event(UUID)

    /// The record's name in iCloud. Changing these would orphan everything already uploaded.
    public var name: String {
        switch self {
        case .dog: "dog"
        case .member(let id): "member-\(id.uuidString)"
        case .event(let id): "event-\(id.uuidString)"
        }
    }

    public init?(name: String) {
        if name == "dog" {
            self = .dog
        } else if name.hasPrefix("member-"), let id = UUID(uuidString: String(name.dropFirst("member-".count))) {
            self = .member(id)
        } else if name.hasPrefix("event-"), let id = UUID(uuidString: String(name.dropFirst("event-".count))) {
            self = .event(id)
        } else {
            return nil
        }
    }
}
