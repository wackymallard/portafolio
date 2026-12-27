import Foundation

public enum DurationFormatter {
    /// A video's length as `m:ss`, or `h:mm:ss` from one hour up,
    /// e.g. "0:42", "12:05", "1:03:09". Anything above zero shows at least "0:01".
    public static func string(for duration: TimeInterval) -> String {
        guard duration > 0 else { return "0:00" }
        let total = max(1, Int(duration.rounded()))
        let hours = total / 3600
        let minutes = (total % 3600) / 60
        let seconds = total % 60
        if hours > 0 {
            return "\(hours):\(twoDigits(minutes)):\(twoDigits(seconds))"
        }
        return "\(minutes):\(twoDigits(seconds))"
    }

    private static func twoDigits(_ value: Int) -> String {
        value < 10 ? "0\(value)" : "\(value)"
    }
}

public enum MediaCountFormatter {
    /// "3 photos", "1 video", "2 photos and 1 video".
    /// With `titleCase`, "3 Photos", "1 Video", "2 Photos and 1 Video", for buttons.
    public static func phrase(for items: [PhotoItem], titleCase: Bool = false) -> String {
        let videos = items.filter(\.isVideo).count
        return phrase(photos: items.count - videos, videos: videos, titleCase: titleCase)
    }

    public static func phrase(photos: Int, videos: Int, titleCase: Bool = false) -> String {
        func count(_ number: Int, _ singular: String) -> String {
            let word = number == 1 ? singular : singular + "s"
            return "\(number) \(titleCase ? word.capitalized : word)"
        }
        switch (photos, videos) {
        case (_, 0): return count(photos, "photo")
        case (0, _): return count(videos, "video")
        default: return "\(count(photos, "photo")) and \(count(videos, "video"))"
        }
    }
}
