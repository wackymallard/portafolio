import PhotoCleanupCore

extension ReviewMode {
    var title: String {
        switch self {
        case .oldestFirst: return "Oldest first"
        case .thisWeekInPastYears: return "This week, years ago"
        case .randomThrowback: return "Random throwback"
        case .screenshots: return "Screenshots"
        case .videos: return "Videos"
        }
    }

    var subtitle: String {
        switch self {
        case .oldestFirst: return "Start at the very beginning of your library."
        case .thisWeekInPastYears: return "Taken around today's date in past years."
        case .randomThrowback: return "A shuffle of anything more than a year old."
        case .screenshots: return "Old screenshots are the quickest wins."
        case .videos: return "Longest first. Videos take up the most space."
        }
    }

    var symbolName: String {
        switch self {
        case .oldestFirst: return "clock.arrow.circlepath"
        case .thisWeekInPastYears: return "calendar"
        case .randomThrowback: return "shuffle"
        case .screenshots: return "camera.viewfinder"
        case .videos: return "video"
        }
    }

    /// Shown when a mode has nothing left to review.
    var emptyMessage: String {
        switch self {
        case .oldestFirst:
            return "You've reviewed everything in your library. Impressive!"
        case .thisWeekInPastYears:
            return "Nothing left to review from this week in past years. Try another mode, or check back tomorrow."
        case .randomThrowback:
            return "You've reviewed everything that's more than a year old."
        case .screenshots:
            return "No unreviewed screenshots left. Nice and tidy."
        case .videos:
            return "No unreviewed videos left. Nice work."
        }
    }
}
