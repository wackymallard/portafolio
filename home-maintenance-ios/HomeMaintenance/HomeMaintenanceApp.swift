import SwiftData
import SwiftUI
import UserNotifications

@main
struct HomeMaintenanceApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(appDelegate.store)
                .modelContainer(appDelegate.container)
                .preferredColorScheme(LaunchOptions.colorScheme)
        }
    }
}

/// Owns the data and the notification handler. They live here, not in the view,
/// because iOS can launch the app in the background just to handle a "Mark Done"
/// tapped on a notification, before any window exists.
@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {
    let container: ModelContainer
    let store: TaskStore
    private let notificationHandler: NotificationHandler

    override init() {
        AppSettings.registerDefaults()
        let container: ModelContainer
        do {
            container = try ModelContainer(
                for: MaintenanceTask.self, CompletionRecord.self,
                configurations: ModelConfiguration(isStoredInMemoryOnly: LaunchOptions.usesTemporaryData))
        } catch {
            fatalError("Couldn't open the task database: \(error)")
        }
        let store = TaskStore(context: container.mainContext)
        self.container = container
        self.store = store
        notificationHandler = NotificationHandler(store: store)
        super.init()
    }

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        #if DEBUG
            LaunchOptions.addSampleTasks(to: store)
        #endif
        // Must be set before launch finishes or a tapped notification is lost.
        let center = UNUserNotificationCenter.current()
        center.delegate = notificationHandler
        center.setNotificationCategories([NotificationHandler.reminderCategory])
        return true
    }
}
