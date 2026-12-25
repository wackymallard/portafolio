import SwiftUI

@main
struct FitCheckApp: App {
    @State private var store = HouseholdStore.forLaunch()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
        }
    }
}
