import SwiftUI

@main
struct PhotoCleanupTimerApp: App {
    @State private var progress = ProgressModel()
    @State private var library = PhotoLibraryService()
    @State private var store = SubscriptionStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(progress)
                .environment(library)
                .environment(store)
                .task { await store.refreshEntitlements() }
        }
    }
}
