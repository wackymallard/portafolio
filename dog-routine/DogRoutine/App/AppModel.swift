import CloudKit
import Foundation
import RoutineKit

/// Owns the routine and its sharing for as long as the app runs.
@MainActor
final class AppModel {
    static let shared = AppModel()

    let store: RoutineStore
    /// Nil when the app was built without family sharing.
    let sharing: FamilySharing?

    private init() {
        let folder = LaunchOptions.storageFolder
        store = RoutineStore(file: RoutineFile(url: folder.appendingPathComponent("routine.json")))
        #if DEBUG
        if LaunchOptions.usesDemoData { store.loadDemo() }
        #endif
        sharing = FamilySharing(store: store, folder: folder)
        sharing?.start()
    }

    func receive(_ invitation: CKShare.Metadata) {
        sharing?.receive(invitation)
    }
}
