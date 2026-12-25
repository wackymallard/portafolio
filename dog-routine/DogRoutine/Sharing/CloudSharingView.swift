import CloudKit
import SwiftUI

/// The system screen for inviting people and seeing who has joined.
struct CloudSharingView: UIViewControllerRepresentable {
    let share: CKShare
    let container: CKContainer
    let onStop: () -> Void
    let onFailure: (Error) -> Void

    func makeUIViewController(context: Context) -> UICloudSharingController {
        let controller = UICloudSharingController(share: share, container: container)
        // Everyone in the family can log, so there is no view-only option.
        controller.availablePermissions = [.allowReadWrite, .allowPrivate, .allowPublic]
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: UICloudSharingController, context: Context) {}

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    final class Coordinator: NSObject, UICloudSharingControllerDelegate {
        private let view: CloudSharingView

        init(_ view: CloudSharingView) {
            self.view = view
        }

        func itemTitle(for controller: UICloudSharingController) -> String? {
            view.share[CKShare.SystemFieldKey.title] as? String
        }

        func cloudSharingController(
            _ controller: UICloudSharingController, failedToSaveShareWithError error: Error
        ) {
            view.onFailure(error)
        }

        func cloudSharingControllerDidStopSharing(_ controller: UICloudSharingController) {
            view.onStop()
        }
    }
}
