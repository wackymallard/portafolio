import PhotoCleanupCore

extension ReviewMode {
    var title: String {
        switch self {
        case .oldestFirst: return "Oldest first"
        case .thisWeekInPastYears: return "This week, years ago"
        case .randomThrowback: return "Random throwback"
        case .screenshots: return "Screenshots"
        }
    }

    var subtitle: String {
        switch self {
        case .oldestFirst: return "Start at the very beginning of your library."
        case .thisWeekInPastYears: return "Photos taken around today's date in past years."
        case .randomThrowback: return "A shuffle of photos more than a year old."
        case .screenshots: return "Old screenshots are the quickest wins."
        }
    }

    var symbolName: String {
        switch self {
        case .oldestFirst: return "clock.arrow.circlepath"
        case .thisWeekInPastYears: return "calendar"
        case .randomThrowback: return "shuffle"
        case .screenshots: return "camera.viewfinder"
        }
    }

    /// Shown when a mode has nothing left to review.
    var emptyMessage: String {
        switch self {
        case .oldestFirst:
            return "You've reviewed every photo in your library. Impressive!"
        case .thisWeekInPastYears:
            return "There are no unreviewed photos from this week in past years. Try another mode, or check back tomorrow."
        case .randomThrowback:
            return "You've reviewed every photo that's more than a year old."
        case .screenshots:
            return "No unreviewed screenshots left. Nice and tidy."
        }
    }
}
