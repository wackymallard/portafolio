import SwiftUI

/// Shows onboarding until the user grants photo access, then the home screen.
struct RootView: View {
    @Environment(PhotoLibraryService.self) private var library
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            switch library.authorizationStatus {
            case .authorized, .limited:
                HomeView()
            case .notDetermined:
                OnboardingView()
            default:
                AccessDeniedView()
            }
        }
        .animation(.default, value: library.authorizationStatus)
        .onChange(of: scenePhase) { _, phase in
            // The user may have changed photo access in Settings.
            if phase == .active {
                library.refreshAuthorizationStatus()
            }
        }
    }
}
