import Foundation

/// What this phone keeps on disk.
public struct SavedRoutine: Codable, Equatable, Sendable {
    public var routine = Routine()
    /// Who uses this phone. Not shared with the family.
    public var myMemberID: UUID?

    public init(routine: Routine = Routine(), myMemberID: UUID? = nil) {
        self.routine = routine
        self.myMemberID = myMemberID
    }
}

/// Reads and writes `SavedRoutine` as a JSON file.
public struct RoutineFile: Sendable {
    public let url: URL

    public init(url: URL) {
        self.url = url
    }

    /// - Returns: nil when nothing has been saved yet.
    public func load() throws -> SavedRoutine? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try JSONDecoder().decode(SavedRoutine.self, from: Data(contentsOf: url))
    }

    public func save(_ saved: SavedRoutine) throws {
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(saved).write(to: url, options: .atomic)
    }

    /// Moves a file that can't be read out of the way, so that starting over doesn't overwrite it.
    public func setAside() throws {
        let copy = url.deletingPathExtension()
            .appendingPathExtension("unreadable-\(Int(Date.now.timeIntervalSince1970)).json")
        try FileManager.default.moveItem(at: url, to: copy)
    }
}
