import Foundation

/// Reads and writes the logbook as a JSON file.
public struct LogbookFile: Sendable {
    public let url: URL

    public init(url: URL) {
        self.url = url
    }

    /// - Returns: nil when nothing has been saved yet.
    public func load() throws -> Logbook? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        return try JSONDecoder().decode(Logbook.self, from: Data(contentsOf: url))
    }

    public func save(_ logbook: Logbook) throws {
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(logbook).write(to: url, options: .atomic)
    }

    /// Moves a file that can't be read out of the way, so that starting over doesn't overwrite it.
    public func setAside() throws {
        let copy = url.deletingPathExtension()
            .appendingPathExtension("unreadable-\(Int(Date.now.timeIntervalSince1970)).json")
        try FileManager.default.moveItem(at: url, to: copy)
    }
}
