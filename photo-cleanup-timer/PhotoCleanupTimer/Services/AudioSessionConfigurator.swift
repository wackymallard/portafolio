import AVFoundation

/// Keeps video previews from interrupting whatever the user is listening to.
enum AudioSessionConfigurator {
    /// Muted previews: mix with other apps' audio and respect the silent switch.
    static func useForMutedPreviews() {
        try? AVAudioSession.sharedInstance().setCategory(.ambient, mode: .default)
    }

    /// The user turned sound on: play it even when the phone is on silent.
    static func useForSound() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .moviePlayback)
        try? session.setActive(true)
    }

    /// Session over: hand audio back so the user's music can resume.
    static func finish() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.ambient, mode: .default)
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }
}
