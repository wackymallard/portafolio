import Foundation

/// "just now", "25 min ago", "3 hr 20 min ago", "2 days ago".
///
/// A date in the future also reads as "just now": it means another phone's clock runs slightly ahead.
public func elapsedText(since date: Date, now: Date) -> String {
    let minutes = Int(now.timeIntervalSince(date) / 60)
    let (hours, days) = (minutes / 60, minutes / (24 * 60))

    if minutes < 1 { return "just now" }
    if hours < 1 { return "\(minutes) min ago" }
    if days < 1 {
        let remainder = minutes % 60
        return remainder == 0 ? "\(hours) hr ago" : "\(hours) hr \(remainder) min ago"
    }
    return days == 1 ? "1 day ago" : "\(days) days ago"
}
