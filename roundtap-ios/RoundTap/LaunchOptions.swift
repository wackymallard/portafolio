import Foundation
import RoundKit

/// Lets the UI tests run on their own data. Release builds ignore all of it.
enum LaunchOptions {
    static var storageFolder: URL {
        let support = URL.applicationSupportDirectory
        #if DEBUG
            if has("--test") {
                let folder = support.appendingPathComponent("Tests", isDirectory: true)
                if has("--fresh") { try? FileManager.default.removeItem(at: folder) }
                return folder
            }
        #endif
        return support.appendingPathComponent("RoundTap", isDirectory: true)
    }

    #if DEBUG
        /// Fills the test logbook with workouts for screenshots.
        static func saveDemoData(to file: LogbookFile) {
            guard has("--test"), has("--demo") else { return }
            var logbook = Logbook()
            logbook.addDemo("Cindy", daysAgo: 9, splits: [71, 74, 77, 79, 82, 84, 83, 88, 91, 90, 94, 92, 89], extra: 26)
            logbook.addDemo("", daysAgo: 6, splits: [184, 201, 214, 209], extra: 3)
            logbook.addDemo("Nancy", daysAgo: 4, splits: [158, 171, 184, 182, 167], extra: 4)
            logbook.addDemo("Helen", daysAgo: 1, splits: [238, 261, 256], extra: 5)
            if has("--running") {
                logbook.play([131, 139, 145, 142], from: .now - (131 + 139 + 145 + 142 + 48))
            }
            try? file.save(logbook)
        }

        private static func has(_ flag: String) -> Bool {
            ProcessInfo.processInfo.arguments.contains(flag)
        }
    #endif
}

#if DEBUG
    extension Logbook {
        /// - Returns: when the last round ended.
        @discardableResult
        fileprivate mutating func play(_ splits: [TimeInterval], from start: Date) -> Date {
            tap(at: start)
            return splits.reduce(start) { end, split in
                tap(at: end + split)
                return end + split
            }
        }

        fileprivate mutating func addDemo(_ name: String, daysAgo: Int, splits: [TimeInterval], extra: TimeInterval) {
            let evening = Calendar.current.startOfDay(for: .now) + 18.2 * 3600
            let end = play(splits, from: evening - Double(daysAgo) * 86400)
            if let workout = finish(at: end + extra) { rename(workout.id, to: name) }
        }
    }
#endif
