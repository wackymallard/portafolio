import Foundation

/// Everything the family shares: the dog, the people, and every meal and walk.
public struct Routine: Codable, Equatable, Sendable {
    public private(set) var dog: Dog?
    /// Includes people who have been removed; see `activeMembers`.
    public private(set) var members: [Member] = []
    /// Newest first.
    public private(set) var events: [CareEvent] = []

    public init() {}

    // MARK: Changing it

    /// Stores a record, replacing whatever had the same key.
    public mutating func save(_ record: Record) {
        switch record {
        case .dog(let dog):
            self.dog = dog
        case .member(let member):
            if let index = members.firstIndex(where: { $0.id == member.id }) {
                members[index] = member
            } else {
                members.append(member)
            }
        case .event(let event):
            events.removeAll { $0.id == event.id }
            let index = events.firstIndex { $0.date <= event.date } ?? events.endIndex
            events.insert(event, at: index)
        }
    }

    /// Takes in a record from another phone. The most recent edit wins.
    ///
    /// - Returns: false when this phone's version is newer and was kept.
    @discardableResult
    public mutating func merge(_ incoming: Record) -> Bool {
        if let current = record(for: incoming.key), current.modifiedAt > incoming.modifiedAt {
            return false
        }
        save(incoming)
        return true
    }

    public mutating func remove(_ key: RecordKey) {
        switch key {
        case .dog: dog = nil
        case .member(let id): members.removeAll { $0.id == id }
        case .event(let id): events.removeAll { $0.id == id }
        }
    }

    // MARK: Looking things up

    public func record(for key: RecordKey) -> Record? {
        switch key {
        case .dog: dog.map(Record.dog)
        case .member(let id): member(id).map(Record.member)
        case .event(let id): events.first { $0.id == id }.map(Record.event)
        }
    }

    public var allKeys: [RecordKey] {
        (dog == nil ? [] : [.dog]) + members.map { .member($0.id) } + events.map { .event($0.id) }
    }

    public var activeMembers: [Member] {
        members.filter { !$0.isRemoved }
    }

    public func member(_ id: UUID) -> Member? {
        members.first { $0.id == id }
    }

    /// The answer to "who last fed (or walked) the dog?"
    public func lastEvent(of kind: CareKind) -> CareEvent? {
        events.first { $0.kind == kind }
    }

    public func events(on day: Date, calendar: Calendar = .current) -> [CareEvent] {
        events.filter { calendar.isDate($0.date, inSameDayAs: day) }
    }

    public func count(of kind: CareKind, on day: Date, calendar: Calendar = .current) -> Int {
        events(on: day, calendar: calendar).filter { $0.kind == kind }.count
    }

    public struct Day: Identifiable, Equatable, Sendable {
        /// Midnight at the start of the day.
        public let start: Date
        /// Newest first.
        public var events: [CareEvent]

        public var id: Date { start }

        public func count(of kind: CareKind) -> Int {
            events.filter { $0.kind == kind }.count
        }
    }

    /// The whole history grouped by day, newest day first.
    public func days(calendar: Calendar = .current) -> [Day] {
        var days: [Day] = []
        for event in events {
            let start = calendar.startOfDay(for: event.date)
            if days.last?.start == start {
                days[days.count - 1].events.append(event)
            } else {
                days.append(Day(start: start, events: [event]))
            }
        }
        return days
    }

    // MARK: Avoiding a second breakfast

    /// A reason to check with the person before logging.
    public enum Caution: Equatable, Sendable {
        /// Someone did the same thing around the same time.
        case tooSoon(CareEvent)
        /// The dog has already had every meal planned for that day.
        case fullyFed(count: Int, last: CareEvent)
    }

    /// - Parameter ignoring: the entry being edited, so it doesn't clash with itself.
    public func caution(
        logging kind: CareKind, at date: Date, ignoring: UUID? = nil, calendar: Calendar = .current
    ) -> Caution? {
        let others = events.filter { $0.kind == kind && $0.id != ignoring }

        let nearest = others.min { abs($0.date.timeIntervalSince(date)) < abs($1.date.timeIntervalSince(date)) }
        if let nearest, abs(nearest.date.timeIntervalSince(date)) < kind.repeatWindow {
            return .tooSoon(nearest)
        }

        // An extra walk is never a problem. An extra meal is.
        if kind == .meal, let dog {
            let sameDay = others.filter { calendar.isDate($0.date, inSameDayAs: date) }
            if let last = sameDay.first, sameDay.count >= dog.mealsPerDay {
                return .fullyFed(count: sameDay.count, last: last)
            }
        }
        return nil
    }
}
