import SwiftUI

/// First launch: explains the app and asks for photo access.
struct OnboardingView: View {
    @Environment(PhotoLibraryService.self) private var library
    @State private var isRequesting = false

    var body: some View {
        VStack(spacing: 32) {
            Spacer(minLength: 0)

            VStack(spacing: 14) {
                Image(systemName: "timer")
                    .font(.system(size: 60, weight: .semibold))
                    .foregroundStyle(.tint)
                Text("Photo Cleanup Timer")
                    .font(.largeTitle.bold())
                    .multilineTextAlignment(.center)
                Text("Tidy years of photos and videos without giving up a weekend.")
                    .font(.title3)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }

            VStack(alignment: .leading, spacing: 22) {
                OnboardingRow(
                    systemImage: "timer",
                    title: "Five minutes at a time",
                    detail: "Short sessions that fit into any day."
                )
                OnboardingRow(
                    systemImage: "hand.draw",
                    title: "Swipe to decide",
                    detail: "Right to keep, left to delete. Undo any time."
                )
                OnboardingRow(
                    systemImage: "checkmark.shield",
                    title: "You stay in control",
                    detail: "Nothing is deleted until you confirm, and deleted items stay in Recently Deleted for 30 days."
                )
            }

            Spacer(minLength: 0)

            VStack(spacing: 12) {
                Button {
                    Task {
                        isRequesting = true
                        await library.requestAccess()
                        isRequesting = false
                    }
                } label: {
                    Text("Allow Photo Access")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(isRequesting)

                Text("Your photos and videos never leave your device.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(28)
    }
}

private struct OnboardingRow: View {
    let systemImage: String
    let title: String
    let detail: String

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: systemImage)
                .font(.title2)
                .foregroundStyle(.tint)
                .frame(width: 36)
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.headline)
                Text(detail)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

#Preview {
    OnboardingView()
        .environment(PhotoLibraryService())
}
