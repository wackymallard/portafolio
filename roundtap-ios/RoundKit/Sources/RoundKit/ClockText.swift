extension Int {
    /// Seconds as a gym clock shows them: "0:07", "12:41", "1:02:09".
    public var clockText: String {
        let (hours, minutes, seconds) = (self / 3600, self / 60 % 60, self % 60)
        let paddedSeconds = seconds < 10 ? "0\(seconds)" : "\(seconds)"
        guard hours > 0 else { return "\(minutes):\(paddedSeconds)" }
        return "\(hours):\(minutes < 10 ? "0" : "")\(minutes):\(paddedSeconds)"
    }

    /// The same time for VoiceOver, which would read "2:05" as a time of day.
    public var spokenTime: String {
        let parts = [(self / 3600, "hour"), (self / 60 % 60, "minute"), (self % 60, "second")]
            .filter { $0.0 > 0 }
            .map { "\($0.0) \($0.1)\($0.0 == 1 ? "" : "s")" }
        return parts.isEmpty ? "0 seconds" : parts.joined(separator: " ")
    }
}
