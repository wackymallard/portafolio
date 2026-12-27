import Foundation

/// What the user wants to happen to a photo.
public enum Decision: String, Codable, Sendable {
    case keep
    case delete
}

/// The photos queued for one session and the decisions made so far.
///
/// Decisions are only recorded here. Nothing touches the photo library until
/// the user confirms on the summary screen.
public struct ReviewSession: Equatable, Sendable {
    public struct Entry: Equatable, Sendable {
        public let photo: PhotoItem
        public var decision: Decision
    }

    public private(set) var queue: [PhotoItem]
    public private(set) var entries: [Entry] = []
    public var clock: SessionClock

    public init(queue: [PhotoItem], duration: TimeInterval) {
        self.queue = queue
        self.clock = SessionClock(duration: duration)
    }

    /// Index of the photo on screen. Every decision moves it forward by one.
    public var position: Int { entries.count }

    /// The photo waiting for a decision, or `nil` when the queue is used up.
    public var current: PhotoItem? {
        position < queue.count ? queue[position] : nil
    }

    /// The photos after the current one, for prefetching.
    public func upcoming(_ count: Int) -> [PhotoItem] {
        Array(queue.dropFirst(position + 1).prefix(max(0, count)))
    }

    public var isOutOfPhotos: Bool { position >= queue.count }

    public func isFinished(at date: Date) -> Bool {
        isOutOfPhotos || clock.isExpired(at: date)
    }

    /// Records a decision for the current photo and moves to the next one.
    /// Returns the photo that was decided, or `nil` if there was none.
    @discardableResult
    public mutating func decide(_ decision: Decision) -> PhotoItem? {
        guard let photo = current else { return nil }
        entries.append(Entry(photo: photo, decision: decision))
        return photo
    }

    /// Takes back the last decision and shows that photo again.
    @discardableResult
    public mutating func undo() -> Entry? {
        entries.popLast()
    }

    /// Changes a decision already made, e.g. from the summary screen.
    public mutating func setDecision(_ decision: Decision, forPhotoID id: String) {
        guard let index = entries.firstIndex(where: { $0.photo.id == id }) else { return }
        entries[index].decision = decision
    }

    public mutating func toggleDecision(forPhotoID id: String) {
        guard let entry = entries.first(where: { $0.photo.id == id }) else { return }
        setDecision(entry.decision == .keep ? .delete : .keep, forPhotoID: id)
    }

    public func decision(forPhotoID id: String) -> Decision? {
        entries.first(where: { $0.photo.id == id })?.decision
    }

    public var reviewedCount: Int { entries.count }

    public var keptCount: Int {
        entries.filter { $0.decision == .keep }.count
    }

    public var photosToDelete: [PhotoItem] {
        entries.filter { $0.decision == .delete }.map(\.photo)
    }

    public var reviewedPhotoIDs: [String] {
        entries.map(\.photo.id)
    }
}
