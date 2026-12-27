import Foundation

/// Whether the user may start another session.
public enum SessionAccess: Equatable, Sendable {
    /// Monetization is off, or the user is subscribed.
    case unlimited
    /// Not subscribed, but some free sessions are left (counting the next one).
    case freeSessions(remaining: Int)
    /// Free sessions are used up; show the paywall.
    case subscriptionRequired

    public var canStartSession: Bool {
        self != .subscriptionRequired
    }
}

/// The pricing rules: a few free sessions, then a yearly subscription.
public struct MonetizationPolicy: Equatable, Sendable {
    /// While `false`, the app is completely free.
    public var isEnabled: Bool
    /// Sessions a new user can finish before the paywall appears.
    public var freeSessionCount: Int

    public init(isEnabled: Bool, freeSessionCount: Int) {
        self.isEnabled = isEnabled
        self.freeSessionCount = max(0, freeSessionCount)
    }

    public func access(isSubscribed: Bool, sessionsCompleted: Int) -> SessionAccess {
        guard isEnabled, !isSubscribed else { return .unlimited }
        let remaining = freeSessionCount - sessionsCompleted
        return remaining > 0 ? .freeSessions(remaining: remaining) : .subscriptionRequired
    }
}
