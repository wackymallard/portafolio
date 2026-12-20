import Foundation
import PhotoCleanupCore

/// The knobs you're most likely to change, in one place.
enum AppConfig {
    /// Length of one cleanup session.
    static let sessionLength: TimeInterval = 5 * 60

    /// Most photos and videos loaded into one session. Nobody gets through more than
    /// this in five minutes, and it keeps memory use small.
    static let maxPhotosPerSession = 500

    /// UserDefaults key for Settings' "Include videos" switch.
    static let includeVideosKey = "sessions.includeVideos"

    // MARK: Monetization

    /// While `false` the app is completely free and the paywall never shows.
    /// Flip to `true` in the release where you start charging $9.99/year.
    static let isMonetizationEnabled = false

    /// Sessions a new user can finish before the paywall appears.
    static let freeSessionCount = 3

    /// Must match the auto-renewable subscription in App Store Connect
    /// and in `PhotoCleanupTimer.storekit`.
    static let yearlySubscriptionID = "com.photocleanuptimer.premium.yearly"

    /// Apple's standard license agreement. Swap in your own terms if you write them.
    static let termsOfUseURL = URL(string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/")!

    /// TODO: Replace with your hosted privacy policy before submitting to the App Store.
    static let privacyPolicyURL = URL(string: "https://example.com/photo-cleanup-timer/privacy")!

    /// UserDefaults key for the debug-only "Preview paywall" switch in Settings.
    static let debugPaywallKey = "debug.previewPaywall"

    static func monetizationPolicy(debugPreviewPaywall: Bool) -> MonetizationPolicy {
        #if DEBUG
        let enabled = isMonetizationEnabled || debugPreviewPaywall
        #else
        let enabled = isMonetizationEnabled
        #endif
        return MonetizationPolicy(isEnabled: enabled, freeSessionCount: freeSessionCount)
    }
}
