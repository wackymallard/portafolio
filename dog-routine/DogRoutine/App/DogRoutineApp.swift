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

/// Invitation links reach the app through the scene delegate, which SwiftUI has no equivalent for.
final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication, configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = SceneDelegate.self
        return configuration
    }
}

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
