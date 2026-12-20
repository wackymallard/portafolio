import PhotoCleanupCore
import SwiftUI
import UIKit

/// The swiping screen: countdown at the top, the photo or video in the
/// middle, Delete / Undo / Keep at the bottom.
struct ReviewingView: View {
    let model: SessionViewModel
    let onClose: () -> Void

    @Environment(PhotoLibraryService.self) private var library
    @Environment(\.displayScale) private var displayScale

    @State private var dragOffset: CGSize = .zero
    @State private var exitingDecision: Decision?
    /// Videos start muted. Once the user turns sound on it stays on for the session.
    @State private var isMuted = true

    /// How far a card has to be dragged, as a share of the screen width, to count.
    private let swipeThreshold: CGFloat = 0.28

    init(model: SessionViewModel, onClose: @escaping () -> Void) {
        self.model = model
        self.onClose = onClose
    }

    var body: some View {
        VStack(spacing: 16) {
            header

            GeometryReader { proxy in
                let pixelSize = CGSize(
                    width: proxy.size.width * displayScale,
                    height: proxy.size.height * displayScale
                )
                ZStack {
                    if let next = model.session.upcoming(1).first {
                        PhotoCard(photo: next, targetSize: pixelSize)
                            .scaleEffect(0.94)
                            .opacity(0.5)
                            .allowsHitTesting(false)
                    }
                    if let photo = model.currentPhoto {
                        PhotoCard(
                            photo: photo,
                            targetSize: pixelSize,
                            playsVideo: true,
                            isMuted: isMuted,
                            onToggleMute: { toggleMute() }
                        )
                        .overlay(alignment: .top) { decisionStamp }
                        .offset(x: dragOffset.width, y: dragOffset.height * 0.15)
                        .rotationEffect(.degrees(Double(dragOffset.width / 22)))
                        .gesture(dragGesture(cardWidth: proxy.size.width))
                        .id(photo.id)
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(accessibilityDescription(for: photo))
                        .accessibilityAction(named: "Keep") { commit(.keep) }
                        .accessibilityAction(named: "Delete") { commit(.delete) }
                        .accessibilityActions {
                            if photo.isVideo {
                                Button(isMuted ? "Turn Sound On" : "Turn Sound Off") { toggleMute() }
                            }
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .task(id: model.session.position) {
                    library.preheat(photoIDs: model.session.upcoming(3).map(\.id), targetSize: pixelSize)
                }
            }

            captionRow
            controls
        }
        .padding(.horizontal)
        .padding(.bottom, 8)
        .sensoryFeedback(.selection, trigger: model.session.reviewedCount)
    }

    // MARK: Pieces

    private var header: some View {
        HStack {
            Button {
                if model.session.reviewedCount == 0 {
                    onClose()
                } else {
                    model.endEarly()
                }
            } label: {
                Image(systemName: "xmark")
                    .font(.headline)
                    .frame(width: 44, height: 44)
                    .background(.thinMaterial, in: Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("End session")

            Spacer()

            TimerRing(
                fractionRemaining: model.fractionRemaining,
                label: CountdownFormatter.string(for: model.remaining)
            )

            Spacer()

            VStack(alignment: .trailing, spacing: 0) {
                Text("\(model.session.reviewedCount)")
                    .font(.title3.weight(.semibold).monospacedDigit())
                    .contentTransition(.numericText())
                Text("reviewed")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            .frame(width: 70, alignment: .trailing)
            .accessibilityElement(children: .combine)
        }
        .padding(.top, 8)
    }

    @ViewBuilder
    private var captionRow: some View {
        if model.session.reviewedCount == 0 {
            Text("Swipe right to keep, left to delete")
                .font(.footnote)
                .foregroundStyle(.secondary)
        } else if let date = model.currentPhoto?.creationDate {
            Text(date, format: .dateTime.month(.wide).day().year())
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.secondary)
        } else {
            Text(" ").font(.subheadline)
        }
    }

    private var controls: some View {
        HStack(spacing: 32) {
            RoundActionButton(systemImage: "trash", tint: .red, diameter: 68, label: "Delete") {
                commit(.delete)
            }
            RoundActionButton(systemImage: "arrow.uturn.backward", tint: .gray, diameter: 52, label: "Undo") {
                model.undo()
            }
            .disabled(!model.canUndo)
            .opacity(model.canUndo ? 1 : 0.4)
            RoundActionButton(systemImage: "checkmark", tint: .green, diameter: 68, label: "Keep") {
                commit(.keep)
            }
        }
        .disabled(exitingDecision != nil)
    }

    @ViewBuilder
    private var decisionStamp: some View {
        let strength = min(abs(dragOffset.width) / 110, 1)
        if dragOffset.width > 0 {
            DecisionStamp(text: "KEEP", color: .green)
                .opacity(strength)
        } else if dragOffset.width < 0 {
            DecisionStamp(text: "DELETE", color: .red)
                .opacity(strength)
        }
    }

    // MARK: Swiping

    private func dragGesture(cardWidth: CGFloat) -> some Gesture {
        DragGesture()
            .onChanged { value in
                guard exitingDecision == nil else { return }
                dragOffset = value.translation
            }
            .onEnded { value in
                guard exitingDecision == nil else { return }
                let threshold = cardWidth * swipeThreshold
                let flung = value.predictedEndTranslation.width
                if value.translation.width > threshold || flung > cardWidth {
                    commit(.keep)
                } else if value.translation.width < -threshold || flung < -cardWidth {
                    commit(.delete)
                } else {
                    withAnimation(.spring(response: 0.3, dampingFraction: 0.7)) {
                        dragOffset = .zero
                    }
                }
            }
    }

    /// Flies the card off screen, then records the decision.
    private func commit(_ decision: Decision) {
        guard exitingDecision == nil, model.currentPhoto != nil else { return }
        exitingDecision = decision
        let direction: CGFloat = decision == .keep ? 1 : -1
        withAnimation(.easeIn(duration: 0.18)) {
            dragOffset = CGSize(width: direction * 700, height: dragOffset.height)
        }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(180))
            model.decide(decision)
            dragOffset = .zero
            exitingDecision = nil
        }
    }

    private func toggleMute() {
        isMuted.toggle()
        if isMuted {
            AudioSessionConfigurator.useForMutedPreviews()
        } else {
            AudioSessionConfigurator.useForSound()
        }
    }

    private func accessibilityDescription(for photo: PhotoItem) -> String {
        var description = photo.isVideo ? "Video" : "Photo"
        if photo.isVideo {
            let length = Duration.seconds(photo.duration.rounded())
                .formatted(.units(allowed: [.hours, .minutes, .seconds], width: .wide))
            description += ", \(length)"
        }
        if let date = photo.creationDate {
            description += ", from \(date.formatted(date: .long, time: .omitted))"
        }
        return description
    }
}

// MARK: - Small views used above

/// One photo or video, letterboxed on a rounded card.
///
/// Videos show a still frame straight away. With `playsVideo` on, the video
/// then plays on a loop over it, with a sound button.
struct PhotoCard: View {
    let photo: PhotoItem
    let targetSize: CGSize
    let playsVideo: Bool
    let isMuted: Bool
    let onToggleMute: () -> Void

    @Environment(PhotoLibraryService.self) private var library
    @State private var image: UIImage?

    init(
        photo: PhotoItem,
        targetSize: CGSize,
        playsVideo: Bool = false,
        isMuted: Bool = true,
        onToggleMute: @escaping () -> Void = {}
    ) {
        self.photo = photo
        self.targetSize = targetSize
        self.playsVideo = playsVideo
        self.isMuted = isMuted
        self.onToggleMute = onToggleMute
    }

    var body: some View {
        RoundedRectangle(cornerRadius: 24, style: .continuous)
            .fill(Color(.secondarySystemBackground))
            .overlay {
                ZStack {
                    if let image {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                    } else {
                        ProgressView()
                    }
                    if photo.isVideo && playsVideo {
                        VideoPreview(videoID: photo.id, isMuted: isMuted)
                    }
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .overlay(alignment: .bottom) {
                if photo.isVideo {
                    videoBar
                }
            }
            .shadow(color: .black.opacity(0.12), radius: 12, y: 6)
            .task(id: photo.id) {
                for await loaded in library.images(for: photo.id, targetSize: targetSize) {
                    image = loaded
                }
            }
    }

    private var videoBar: some View {
        HStack {
            Label(DurationFormatter.string(for: photo.duration), systemImage: "video.fill")
                .font(.caption.weight(.semibold).monospacedDigit())
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(.ultraThinMaterial, in: Capsule())
            Spacer()
            if playsVideo {
                Button(action: onToggleMute) {
                    Image(systemName: isMuted ? "speaker.slash.fill" : "speaker.wave.2.fill")
                        .font(.subheadline.weight(.semibold))
                        .frame(width: 40, height: 40)
                        .background(.ultraThinMaterial, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isMuted ? "Turn sound on" : "Turn sound off")
            }
        }
        .padding(12)
    }
}

private struct DecisionStamp: View {
    let text: String
    let color: Color

    var body: some View {
        Text(text)
            .font(.system(.title, design: .rounded).weight(.heavy))
            .foregroundStyle(color)
            .padding(.horizontal, 16)
            .padding(.vertical, 6)
            .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .strokeBorder(color, lineWidth: 3)
            }
            .padding(.top, 24)
    }
}

private struct RoundActionButton: View {
    let systemImage: String
    let tint: Color
    let diameter: CGFloat
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: diameter * 0.38, weight: .bold))
                .foregroundStyle(tint)
                .frame(width: diameter, height: diameter)
                .background(tint.opacity(0.14), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// The countdown: a ring that empties over five minutes, with m:ss inside.
struct TimerRing: View {
    let fractionRemaining: Double
    let label: String

    var body: some View {
        ZStack {
            Circle()
                .stroke(ringColor.opacity(0.18), lineWidth: 6)
            Circle()
                .trim(from: 0, to: max(0, min(1, fractionRemaining)))
                .stroke(ringColor, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(.linear(duration: 0.25), value: fractionRemaining)
            Text(label)
                .font(.system(.title3, design: .rounded).weight(.semibold).monospacedDigit())
        }
        .frame(width: 84, height: 84)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Time left")
        .accessibilityValue(label)
    }

    private var ringColor: Color {
        fractionRemaining < 0.2 ? .orange : .accentColor
    }
}
