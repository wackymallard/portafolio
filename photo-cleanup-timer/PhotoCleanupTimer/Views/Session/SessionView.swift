import PhotoCleanupCore
import SwiftUI

/// Full-screen container for one session: loading, swiping, then the summary.
struct SessionView: View {
    @Environment(PhotoLibraryService.self) private var library
    @Environment(ProgressModel.self) private var progress
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(AppConfig.includeVideosKey) private var includeVideos = true

    @State private var model: SessionViewModel

    @MainActor
    init(mode: ReviewMode) {
        _model = State(initialValue: SessionViewModel(mode: mode))
    }

    var body: some View {
        ZStack {
            Color(.systemBackground).ignoresSafeArea()

            switch model.phase {
            case .loading:
                ProgressView("Finding photos and videos…")
            case .reviewing:
                ReviewingView(model: model, onClose: { dismiss() })
            case .finished(let reason):
                SessionSummaryView(model: model, reason: reason, onDone: { dismiss() })
            case .nothingToReview:
                ContentUnavailableView {
                    Label("Nothing to review", systemImage: "checkmark.circle")
                } description: {
                    Text(model.mode.emptyMessage)
                } actions: {
                    Button("Back") { dismiss() }
                        .buttonStyle(.borderedProminent)
                }
            }
        }
        .task {
            await model.load(
                from: library,
                excluding: progress.snapshot.reviewedPhotoIDs,
                includeVideos: includeVideos
            )
        }
        .task {
            while !Task.isCancelled {
                model.tick()
                try? await Task.sleep(for: .milliseconds(250))
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                model.resume()
            } else {
                model.pause()
            }
        }
        .onAppear { AudioSessionConfigurator.useForMutedPreviews() }
        .onDisappear {
            library.stopPreheating()
            AudioSessionConfigurator.finish()
        }
        .sensoryFeedback(trigger: model.phase) { _, newPhase in
            if case .finished(.timeUp) = newPhase { return .success }
            return nil
        }
    }
}
