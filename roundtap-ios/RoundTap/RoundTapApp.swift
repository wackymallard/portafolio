import RoundKit
import SwiftUI

@main
struct RoundTapApp: App {
    @State private var store: WorkoutStore

    init() {
        let file = LogbookFile(url: LaunchOptions.storageFolder.appendingPathComponent("Logbook.json"))
        #if DEBUG
            LaunchOptions.saveDemoData(to: file)
        #endif
        _store = State(initialValue: WorkoutStore(file: file))
    }

    var body: some Scene {
        WindowGroup {
            CounterView()
                .environment(store)
        }
    }
}
