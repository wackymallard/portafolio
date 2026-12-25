import Foundation

/// A pausable countdown for one cleanup session.
///
/// Time is measured from wall-clock dates rather than counted in ticks, so the
/// countdown stays exact even when the UI skips frames. Pause it while the app
/// is in the background so the user always gets their full five minutes.
public struct SessionClock: Equatable, Sendable {
    public let duration: TimeInterval

    /// Time used up before the most recent resume.
    private var banked: TimeInterval = 0
    /// When the clock last started running, or `nil` while paused.
    private var resumedAt: Date?

    public init(duration: TimeInterval) {
        precondition(duration > 0, "A session needs a positive duration")
        self.duration = duration
    }

    public var isRunning: Bool { resumedAt != nil }

    /// Starts or resumes the countdown. Does nothing if it's already running.
    public mutating func start(at date: Date) {
        guard resumedAt == nil else { return }
        resumedAt = date
    }

    /// Pauses the countdown. Does nothing if it's already paused.
    public mutating func pause(at date: Date) {
        guard let resumedAt else { return }
        banked += max(0, date.timeIntervalSince(resumedAt))
        self.resumedAt = nil
    }

    /// Seconds used so far, never more than `duration`.
    public func elapsed(at date: Date) -> TimeInterval {
        var total = banked
        if let resumedAt {
            total += max(0, date.timeIntervalSince(resumedAt))
        }
        return min(total, duration)
    }

    public func remaining(at date: Date) -> TimeInterval {
        duration - elapsed(at: date)
    }

    public func isExpired(at date: Date) -> Bool {
        elapsed(at: date) >= duration
    }

    /// 0 at the start of the session, 1 when time is up.
    public func fractionElapsed(at date: Date) -> Double {
        elapsed(at: date) / duration
    }
}

public enum CountdownFormatter {
    /// Formats seconds left as `m:ss`, e.g. "5:00", "4:59", "0:00".
    ///
    /// Rounds up, so the display only reaches 0:00 when time has truly run out.
    public static func string(for remaining: TimeInterval) -> String {
        let seconds = max(0, Int(remaining.rounded(.up)))
        let minutesPart = seconds / 60
        let secondsPart = seconds % 60
        return secondsPart < 10 ? "\(minutesPart):0\(secondsPart)" : "\(minutesPart):\(secondsPart)"
    }
}
