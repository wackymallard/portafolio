import OSLog
import SwiftData

extension ModelContext {
    /// Saves straight away, so a change survives the app being closed a moment later.
    func saveNow() {
        do {
            try save()
        } catch {
            Logger(subsystem: "FridgeRescue", category: "Storage").error("Save failed: \(error)")
        }
    }
}
