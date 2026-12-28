import AppIntents
import SwiftData
import SwiftUI

@main
struct CartCheckApp: App {
    private let container: ModelContainer
    private let store: ListStore

    init() {
        do {
            container = try ModelContainer(
                for: GroceryItem.self, MessageToCheck.self,
                configurations: ModelConfiguration(isStoredInMemoryOnly: LaunchOptions.usesTemporaryData))
        } catch {
            fatalError("Couldn't open the list's database: \(error)")
        }
        let store = ListStore(context: container.mainContext, defaults: LaunchOptions.defaults)
        self.store = store
        // Shortcuts can start the app in the background, where no screen appears, so the
        // action has to be able to reach the list from here.
        AppDependencyManager.shared.add(dependency: store)
        #if DEBUG
            LaunchOptions.addSamples(to: store)
        #endif
    }

    var body: some Scene {
        WindowGroup {
            ListView()
                .environment(store)
                .modelContainer(container)
                .preferredColorScheme(LaunchOptions.colorScheme)
        }
    }
}
