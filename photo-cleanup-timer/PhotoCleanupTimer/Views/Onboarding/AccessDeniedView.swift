import SwiftUI
import UIKit

/// Shown when the user has turned photo access off.
struct AccessDeniedView: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        ContentUnavailableView {
            Label("Photo access is off", systemImage: "photo.on.rectangle.angled")
        } description: {
            Text("Photo Cleanup Timer needs access to your library to show you photos and videos to review. Turn it on in Settings under Privacy & Security › Photos.")
        } actions: {
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    openURL(url)
                }
            }
            .buttonStyle(.borderedProminent)
        }
    }
}

#Preview {
    AccessDeniedView()
}
