import SwiftData
import SwiftUI

@main
struct ReturnReminderApp: App {
    @UIApplicationDelegateAdaptor private var delegate: AppDelegate

    var body: some Scene {
        WindowGroup {
            ReceiptListView()
                .environment(delegate.settings)
                .environment(delegate.reminders)
        }
        .modelContainer(delegate.container)
    }
}

/// Owns the long-lived objects. Reminders must be ready before launch finishes, because iOS can
/// start the app in the background just to deliver a tap on "Mark as Returned".
@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {
    let container: ModelContainer
    let settings: AppSettings
    let reminders: ReminderCenter

    override init() {
        var inMemory = false
        #if DEBUG
        inMemory = DemoData.isRequested
        #endif
        // A new install has no such folder yet. The store recovers on its own, but logs pages of errors first.
        try? FileManager.default.createDirectory(at: .applicationSupportDirectory, withIntermediateDirectories: true)
        do {
            container = try ModelContainer(for: Receipt.self, ReceiptPage.self,
                                           configurations: ModelConfiguration(isStoredInMemoryOnly: inMemory))
        } catch {
            fatalError("The receipt store could not be opened: \(error)")
        }
        #if DEBUG
        if inMemory { DemoData.fill(container.mainContext) }
        #endif
        settings = AppSettings()
        reminders = ReminderCenter(container: container, settings: settings)
        super.init()
    }
}
