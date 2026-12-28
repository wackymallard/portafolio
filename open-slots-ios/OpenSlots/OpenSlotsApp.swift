import SwiftUI

@main
struct OpenSlotsApp: App {
    @State private var model = AppModel(source: LaunchOptions.calendar)

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(LaunchOptions.colorScheme)
        }
    }
}
