/// How long a warranty lasts.
public enum WarrantyTerm: Hashable, Sendable {
    case length(Int, TimeUnit)
    case until(CalendarDay)
    case lifetime

    /// The last day covered, or nil for a lifetime warranty.
    ///
    /// A 1-year warranty bought on 3 March ends on 3 March. Some makers stop a day
    /// earlier, which is one reason reminders arrive well before the end.
    public func end(from purchase: CalendarDay) -> CalendarDay? {
        switch self {
        case .length(let value, let unit): purchase.adding(value, unit)
        case .until(let day): day
        case .lifetime: nil
        }
    }

    /// "1 year", "90 days". Nil when the term is an exact date.
    public var name: String? {
        switch self {
        case .length(let value, let unit): CoverageText.count(value, unit.rawValue)
        case .until: nil
        case .lifetime: "Lifetime"
        }
    }
}

/// The groups shown in the vault, in order.
public enum CoverageStatus: Int, CaseIterable, Sendable {
    case endingSoon, covered, ended
}

public struct Coverage: Hashable, Sendable {
    /// How close the end has to be to count as "ending soon".
    public static let soonDays = 30

    public let start: CalendarDay
    /// Nil for a lifetime warranty.
    public let end: CalendarDay?

    public init(purchased start: CalendarDay, term: WarrantyTerm) {
        self.start = start
        self.end = term.end(from: start)
    }

    /// Nil for a lifetime warranty. Negative once it has ended.
    public func daysLeft(on day: CalendarDay) -> Int? {
        end.map { day.days(until: $0) }
    }

    public func status(on day: CalendarDay) -> CoverageStatus {
        switch daysLeft(on: day) {
        case nil: .covered
        case .some(..<0): .ended
        case .some(0...Self.soonDays): .endingSoon
        default: .covered
        }
    }

    /// The share of the warranty still ahead: 1 on the day of purchase, 0 once it has ended.
    public func fractionLeft(on day: CalendarDay) -> Double {
        guard let end else { return 1 }
        let total = start.days(until: end)
        guard total > 0 else { return day <= end ? 1 : 0 }
        return min(max(Double(day.days(until: end)) / Double(total), 0), 1)
    }

    /// Puts what ends first at the top and lifetime warranties last.
    public static func endsEarlier(_ lhs: Coverage, _ rhs: Coverage) -> Bool {
        switch (lhs.end, rhs.end) {
        case (let left?, let right?): left < right
        case (.some, nil): true
        case (nil, _): false
        }
    }
}

public enum CoverageText {
    /// "Last day", "12 days left", "8 months left", "3 years left".
    /// Rounds down, so it never promises more cover than there is.
    public static func remaining(_ coverage: Coverage, on day: CalendarDay) -> String {
        guard let end = coverage.end else { return "Lifetime" }
        let days = day.days(until: end)
        let months = day.months(until: end)
        switch days {
        case ..<0: return "Ended"
        case 0: return "Last day"
        case 1...60: return "\(count(days, "day")) left"
        default: return months < 24 ? "\(count(months, "month")) left" : "\(count(months / 12, "year")) left"
        }
    }

    /// "1 day", "3 days".
    public static func count(_ value: Int, _ noun: String) -> String {
        value == 1 ? "1 \(noun)" : "\(value) \(noun)s"
    }
}
