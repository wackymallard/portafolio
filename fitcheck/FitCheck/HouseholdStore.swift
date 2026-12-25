import FitKit
import Foundation
import Observation

/// Keeps the measurements in one small file on the phone.
@MainActor @Observable
final class HouseholdStore {
    private(set) var household: Household
    /// Something the person should know about their saved measurements.
    var problem: String?

    /// Nil keeps everything in memory.
    private let file: URL?

    init(household: Household) {
        self.household = household
        file = nil
    }

    init(file: URL) {
        self.file = file
        household = Household()
        guard FileManager.default.fileExists(atPath: file.path) else { return }
        do {
            household = try JSONDecoder().decode(Household.self, from: Data(contentsOf: file))
        } catch {
            // Move it aside, or the next save would overwrite measurements that might be recoverable.
            let copy = file.deletingPathExtension()
                .appendingPathExtension("unreadable-\(Int(Date.now.timeIntervalSince1970)).json")
            try? FileManager.default.moveItem(at: file, to: copy)
            problem = "FitCheck couldn't read your saved measurements, so it's starting empty. The old file was kept."
        }
    }

    func update(_ change: (inout Household) -> Void) {
        // On a copy, because a change that reads `household` while it's being changed would crash.
        var changed = household
        change(&changed)
        household = changed
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(
                at: file.deletingLastPathComponent(), withIntermediateDirectories: true
            )
            try JSONEncoder().encode(household).write(to: file, options: .atomic)
        } catch {
            problem = "Your last change couldn't be saved. Free up some space on this iPhone and try again."
        }
    }
}

extension HouseholdStore {
    static func forLaunch() -> HouseholdStore {
        let file = URL.applicationSupportDirectory.appending(path: "household.json")
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("-demo") { return HouseholdStore(household: .demo) }
        if arguments.contains("-startOver") { try? FileManager.default.removeItem(at: file) }
        #endif
        return HouseholdStore(file: file)
    }
}
