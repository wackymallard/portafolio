import AVFoundation
import SwiftUI
import UIKit

/// Plays a library video on a loop, filling the card the same way the still
/// frame underneath does, so the switch from still to video is seamless.
struct VideoPreview: View {
    let videoID: String
    let isMuted: Bool

    @Environment(PhotoLibraryService.self) private var library
    @Environment(\.scenePhase) private var scenePhase
    @State private var player: AVQueuePlayer?
    @State private var looper: AVPlayerLooper?

    init(videoID: String, isMuted: Bool) {
        self.videoID = videoID
        self.isMuted = isMuted
    }

    var body: some View {
        ZStack {
            if let player {
                PlayerLayerView(player: player)
            }
        }
        .task(id: videoID) {
            for await item in library.playerItems(for: videoID) {
                let queuePlayer = AVQueuePlayer()
                queuePlayer.isMuted = isMuted
                looper = AVPlayerLooper(player: queuePlayer, templateItem: item)
                player = queuePlayer
                queuePlayer.play()
            }
        }
        .onChange(of: isMuted) { _, muted in
            player?.isMuted = muted
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                player?.play()
            } else {
                player?.pause()
            }
        }
        .onDisappear {
            player?.pause()
            looper?.disableLooping()
            player = nil
            looper = nil
        }
        .allowsHitTesting(false)
    }
}

/// Hosts an `AVPlayerLayer` without any playback controls, so swipe
/// gestures on the card keep working.
private struct PlayerLayerView: UIViewRepresentable {
    let player: AVPlayer

    func makeUIView(context: Context) -> PlayerContainerView {
        let view = PlayerContainerView()
        view.backgroundColor = .clear
        view.playerLayer.videoGravity = .resizeAspect
        view.playerLayer.player = player
        return view
    }

    func updateUIView(_ view: PlayerContainerView, context: Context) {
        if view.playerLayer.player !== player {
            view.playerLayer.player = player
        }
    }
}

private final class PlayerContainerView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }

    var playerLayer: AVPlayerLayer {
        // layerClass guarantees the backing layer is an AVPlayerLayer.
        // swiftlint:disable:next force_cast
        layer as! AVPlayerLayer
    }
}
