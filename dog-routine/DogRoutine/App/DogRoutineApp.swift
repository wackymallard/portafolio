import CloudKit
import SwiftUI

@main
struct DogRoutineApp: App {
    @UIApplicationDelegateAdaptor private var appDelegate: AppDelegate
    @Environment(\.scenePhase) private var scenePhase
    private let model = AppModel.shared

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model.store)
                .environment(model.sharing)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                Task { await model.sharing?.refresh() }
            }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    /// Also runs when a change from someone else's phone wakes the app in the background.
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        if let sharing = AppModel.shared.sharing {
            sharing.start()
            application.registerForRemoteNotifications()
        }
        return true
    }

    func application(
        _ application: UIApplication, configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

/// Invitation links arrive here. SwiftUI has no equivalent.
final class SceneDelegate: NSObject, UIWindowSceneDelegate {
    /// The link opened the app.
    func scene(
        _ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions
    ) {
        if let invitation = options.cloudKitShareMetadata {
            AppModel.shared.receive(invitation)
        }
    }

    /// The app was already running.
    func windowScene(
        _ windowScene: UIWindowScene, userDidAcceptCloudKitShareWith invitation: CKShare.Metadata
    ) {
        AppModel.shared.receive(invitation)
    }
}
