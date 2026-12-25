import SwiftData
import SwiftUI

@main
struct FridgeRescueApp: App {
    @State private var reminders = ReminderCenter()
    private let container = Self.makeContainer()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(reminders)
        }
        .modelContainer(container)
    }

    private static func makeContainer() -> ModelContainer {
        #if DEBUG
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("--demo-data") {
            return DemoData.container
        }
        let inMemory = arguments.contains("--empty")
        #else
        let inMemory = false
        #endif

        do {
            return try ModelContainer(
                for: FoodItem.self, configurations: ModelConfiguration(isStoredInMemoryOnly: inMemory)
            )
        } catch {
            fatalError("Could not open the food database: \(error)")
        }
    }
}
