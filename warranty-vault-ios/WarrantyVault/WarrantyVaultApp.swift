import SwiftData
import SwiftUI
import UserNotifications

@main
struct WarrantyVaultApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            VaultView()
                .environment(appDelegate.store)
                .modelContainer(appDelegate.container)
                .preferredColorScheme(LaunchOptions.colorScheme)
        }
    }
}

/// Owns the data and the notification handler, so a tapped reminder can open its
/// item even when the tap is what launched the app.
@MainActor
final class AppDelegate: NSObject, UIApplicationDelegate {
    let container: ModelContainer
    let store: VaultStore
    private let notificationHandler: NotificationHandler

    override init() {
        AppSettings.registerDefaults()
        let container: ModelContainer
        do {
            container = try ModelContainer(
                for: WarrantyItem.self, ReceiptPage.self,
                configurations: ModelConfiguration(isStoredInMemoryOnly: LaunchOptions.usesTemporaryData))
        } catch {
            fatalError("Couldn't open the vault's database: \(error)")
        }
        let store = VaultStore(context: container.mainContext)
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
            LaunchOptions.addSampleItems(to: store)
        #endif
        // Must be set before launch finishes or a tapped notification is lost.
        UNUserNotificationCenter.current().delegate = notificationHandler
        return true
    }
}
