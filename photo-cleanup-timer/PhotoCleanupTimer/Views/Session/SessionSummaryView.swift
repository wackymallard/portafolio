import PhotoCleanupCore
import SwiftUI
import UIKit

/// End of a session: what was reviewed, and one button to delete the photos
/// and videos marked for deletion. This is the only place the app deletes anything.
struct SessionSummaryView: View {
    let model: SessionViewModel
    let reason: SessionViewModel.EndReason
    let onDone: () -> Void

    @Environment(PhotoLibraryService.self) private var library
    @Environment(ProgressModel.self) private var progress

    @State private var estimatedBytes: Int64 = 0
    @State private var isDeleting = false
    @State private var showingDeleteFailed = false

    init(model: SessionViewModel, reason: SessionViewModel.EndReason, onDone: @escaping () -> Void) {
        self.model = model
        self.reason = reason
        self.onDone = onDone
    }

    private var idsToDelete: [String] { model.photoIDsToDelete }
    private var itemsToDelete: [PhotoItem] { model.session.photosToDelete }

    var body: some View {
        ScrollView {
            VStack(spacing: 28) {
                headline
                stats
                if !model.deletionCandidates.isEmpty {
                    markedPhotos
                }
            }
            .padding()
            .padding(.top, 24)
        }
        .safeAreaInset(edge: .bottom) { actions }
        .task(id: idsToDelete) {
            estimatedBytes = await library.estimatedFileSize(ofPhotoIDs: idsToDelete)
        }
        .alert("Nothing was deleted", isPresented: $showingDeleteFailed) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("iOS didn't delete anything. You can try again, or keep everything.")
        }
    }

    // MARK: Pieces

    private var headline: some View {
        VStack(spacing: 10) {
            Image(systemName: headlineSymbol)
                .font(.system(size: 52))
                .foregroundStyle(.tint)
            Text(headlineTitle)
                .font(.largeTitle.bold())
            Text(headlineMessage)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }

    private var stats: some View {
        HStack(spacing: 12) {
            SummaryStat(value: model.session.reviewedCount, label: "Reviewed")
            SummaryStat(value: model.session.keptCount, label: "Kept")
            SummaryStat(value: idsToDelete.count, label: "To delete")
        }
    }

    private var markedPhotos: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Marked for deletion")
                .font(.headline)
            Text("Tap one to keep it after all.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 8)], spacing: 8) {
                ForEach(model.deletionCandidates, id: \.id) { photo in
                    Button {
                        model.toggleDeletion(of: photo)
                    } label: {
                        ThumbnailCell(photo: photo, isMarkedForDeletion: model.isMarkedForDeletion(photo))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var actions: some View {
        VStack(spacing: 10) {
            if idsToDelete.isEmpty {
                Button {
                    finish(deletedCount: 0, bytesCleared: 0)
                } label: {
                    Text("Done")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            } else {
                Button(role: .destructive) {
                    Task { await deleteMarkedPhotos() }
                } label: {
                    Group {
                        if isDeleting {
                            ProgressView().tint(.white)
                        } else {
                            Text("Delete \(MediaCountFormatter.phrase(for: itemsToDelete, titleCase: true))")
                                .font(.headline)
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .tint(.red)
                .controlSize(.large)
                .disabled(isDeleting)

                if estimatedBytes > 0 {
                    Text("About \(ByteCountFormatter.string(fromByteCount: estimatedBytes, countStyle: .file)). Deleted items stay in Recently Deleted for 30 days.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }

                Button("Keep Everything") {
                    finish(deletedCount: 0, bytesCleared: 0)
                }
                .disabled(isDeleting)
            }
        }
        .padding()
        .background(.bar)
    }

    // MARK: Actions

    private func deleteMarkedPhotos() async {
        let ids = idsToDelete
        isDeleting = true
        defer { isDeleting = false }

        // Measure first: once deleted, the items can't be looked up any more.
        let bytes = await library.estimatedFileSize(ofPhotoIDs: ids)
        do {
            try await library.deletePhotos(withIDs: ids)
            finish(deletedCount: ids.count, bytesCleared: bytes)
        } catch {
            // Most often the user tapped "Don't Allow" in the iOS prompt.
            showingDeleteFailed = true
        }
    }

    private func finish(deletedCount: Int, bytesCleared: Int64) {
        if model.session.reviewedCount > 0 {
            progress.record(model.summary(deletedCount: deletedCount, bytesCleared: bytesCleared))
        }
        onDone()
    }

    // MARK: Copy

    private var headlineSymbol: String {
        switch reason {
        case .timeUp: return "alarm.fill"
        case .outOfPhotos: return "sparkles"
        case .endedEarly: return "flag.checkered"
        }
    }

    private var headlineTitle: String {
        switch reason {
        case .timeUp: return "Time's up!"
        case .outOfPhotos: return "All caught up"
        case .endedEarly: return "Session ended"
        }
    }

    private var headlineMessage: String {
        switch reason {
        case .timeUp: return "Five minutes well spent. Here's how it went."
        case .outOfPhotos: return "You've been through everything in this set."
        case .endedEarly: return "Every little bit helps. Here's what you did."
        }
    }
}

private struct SummaryStat: View {
    let value: Int
    let label: String

    var body: some View {
        VStack(spacing: 4) {
            Text(value.formatted())
                .font(.title.bold().monospacedDigit())
            Text(label)
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 14)
        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// A square thumbnail with a badge saying whether it will be deleted,
/// and the length for videos.
private struct ThumbnailCell: View {
    let photo: PhotoItem
    let isMarkedForDeletion: Bool

    @Environment(PhotoLibraryService.self) private var library
    @Environment(\.displayScale) private var displayScale
    @State private var image: UIImage?

    init(photo: PhotoItem, isMarkedForDeletion: Bool) {
        self.photo = photo
        self.isMarkedForDeletion = isMarkedForDeletion
    }

    var body: some View {
        Color(.secondarySystemBackground)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .opacity(isMarkedForDeletion ? 1 : 0.5)
            .overlay(alignment: .bottomLeading) {
                if photo.isVideo {
                    Label(DurationFormatter.string(for: photo.duration), systemImage: "video.fill")
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(.white)
                        .shadow(color: .black.opacity(0.6), radius: 2)
                        .padding(6)
                }
            }
            .overlay(alignment: .topTrailing) {
                Image(systemName: isMarkedForDeletion ? "trash.circle.fill" : "checkmark.circle.fill")
                    .symbolRenderingMode(.palette)
                    .foregroundStyle(Color.white, isMarkedForDeletion ? Color.red : Color.green)
                    .font(.title2)
                    .padding(6)
            }
            .task(id: photo.id) {
                let side = 120 * displayScale
                for await loaded in library.images(for: photo.id, targetSize: CGSize(width: side, height: side), fill: true) {
                    image = loaded
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(
                "\(photo.isVideo ? "Video" : "Photo"), \(isMarkedForDeletion ? "marked for deletion" : "will be kept")"
            )
            .accessibilityHint("Double-tap to change")
    }
}
