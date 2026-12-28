import CartKit
import SwiftUI

/// Switches used by the UI tests. Release builds ignore them.
@MainActor
enum LaunchOptions {
    static var usesTemporaryData: Bool { has("-temporaryData") }
    /// Nil follows the phone's setting.
    static var colorScheme: ColorScheme? { has("-dark") ? .dark : nil }

    static var defaults: UserDefaults {
        guard usesTemporaryData, let defaults = UserDefaults(suiteName: "temporary") else { return .standard }
        defaults.removePersistentDomain(forName: "temporary")
        return defaults
    }

    private static func has(_ flag: String) -> Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains(flag)
        #else
            false
        #endif
    }

    #if DEBUG
        static func addSamples(to store: ListStore) {
            guard usesTemporaryData, has("-sampleList") else { return }
            store.receive("Milk, a dozen eggs, 2 loaves of bread, bananas and a big bag of chips", from: "Ana")
            store.receive("Can you get 1 lb ground beef, cherry tomatoes, tortillas and paper towels?", from: "Ben")
            store.receive("coffee, 3 avocados, dog food, milk, ice cream", from: "Ben")
            store.receive("Can you pick up the balloons on your way home?", from: "Ana")
            store.sampleCart(["Bananas", "Coffee"])
        }
    #endif
}
