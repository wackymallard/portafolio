import Foundation

/// The few facts about a library photo that the review logic needs.
/// The app builds these from `PHAsset`s.
public struct PhotoItem: Hashable, Sendable {
    /// `PHAsset.localIdentifier`
    public let id: String
    public let creationDate: Date?
    public let isScreenshot: Bool

    public init(id: String, creationDate: Date?, isScreenshot: Bool = false) {
        self.id = id
        self.creationDate = creationDate
        self.isScreenshot = isScreenshot
    }
}

/// Which photos a session shows, and in what order.
public enum ReviewMode: String, CaseIterable, Codable, Identifiable, Sendable {
    /// Start at the very beginning of the library.
    case oldestFirst
    /// Photos taken within a few days of today's date in earlier years.
    case thisWeekInPastYears
    /// A shuffle of photos that are at least a year old.
    case randomThrowback
    /// Screenshots, oldest first. Usually the quickest wins.
    case screenshots

    public var id: String { rawValue }
}

/// Picks and orders the photos for a session.
public struct ReviewQueueBuilder: Sendable {
    public var calendar: Calendar
    /// How many days either side of today's date count as "this week".
    public var anniversaryWindowDays: Int

    public init(calendar: Calendar = .current, anniversaryWindowDays: Int = 3) {
        self.calendar = calendar
        self.anniversaryWindowDays = anniversaryWindowDays
    }

    public func build(
        from items: [PhotoItem],
        mode: ReviewMode,
        excluding reviewedIDs: Set<String>,
        now: Date,
        limit: Int
    ) -> [PhotoItem] {
        var generator = SystemRandomNumberGenerator()
        return build(from: items, mode: mode, excluding: reviewedIDs, now: now, limit: limit, using: &generator)
    }

    public func build<Generator: RandomNumberGenerator>(
        from items: [PhotoItem],
        mode: ReviewMode,
        excluding reviewedIDs: Set<String>,
        now: Date,
        limit: Int,
        using generator: inout Generator
    ) -> [PhotoItem] {
        guard limit > 0 else { return [] }
        let candidates = items.filter { !reviewedIDs.contains($0.id) }

        let ordered: [PhotoItem]
        switch mode {
        case .oldestFirst:
            ordered = Self.oldestFirst(candidates)
        case .thisWeekInPastYears:
            ordered = Self.oldestFirst(candidates.filter { isNearAnniversary(of: $0.creationDate, now: now) })
        case .randomThrowback:
            let cutoff = calendar.date(byAdding: .year, value: -1, to: now) ?? now
            ordered = candidates
                .filter { photo in
                    guard let date = photo.creationDate else { return false }
                    return date <= cutoff
                }
                .shuffled(using: &generator)
        case .screenshots:
            ordered = Self.oldestFirst(candidates.filter(\.isScreenshot))
        }
        return Array(ordered.prefix(limit))
    }

    /// Sorts by creation date, oldest first. Photos without a date go last.
    /// Ties are broken by id so the order never changes between launches.
    static func oldestFirst(_ items: [PhotoItem]) -> [PhotoItem] {
        items.sorted { lhs, rhs in
            switch (lhs.creationDate, rhs.creationDate) {
            case let (left?, right?):
                return left == right ? lhs.id < rhs.id : left < right
            case (.some, .none):
                return true
            case (.none, .some):
                return false
            case (.none, .none):
                return lhs.id < rhs.id
            }
        }
    }

    /// True when `date` falls within the window around today's month and day
    /// in an earlier year. Handles windows that cross New Year.
    func isNearAnniversary(of date: Date?, now: Date) -> Bool {
        guard let date else { return false }
        let currentYear = calendar.component(.year, from: now)
        let today = calendar.dateComponents([.month, .day], from: now)
        let photoYear = calendar.component(.year, from: date)
        let photoDay = calendar.startOfDay(for: date)

        for year in (photoYear - 1)...(photoYear + 1) where year < currentYear {
            var anchorComponents = DateComponents()
            anchorComponents.year = year
            anchorComponents.month = today.month
            anchorComponents.day = today.day
            guard let anchor = calendar.date(from: anchorComponents) else { continue }
            let distance = calendar.dateComponents([.day], from: calendar.startOfDay(for: anchor), to: photoDay).day
            if let distance, abs(distance) <= anniversaryWindowDays {
                return true
            }
        }
        return false
    }
}
