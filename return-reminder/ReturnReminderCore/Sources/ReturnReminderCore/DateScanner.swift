import Foundation

/// Finds dates in receipt text. Expects text that has been through `foldedForMatching`.
struct DateScanner {
    struct Match: Equatable {
        let day: CalendarDay
        /// The other way to read a date like 03/04/2027, when that day is in range too.
        let otherReading: CalendarDay?
        let position: Int
    }

    /// How to read 03/04/2027: true for 3 April, false for March 4.
    let dayFirst: Bool

    /// Dates in `text` that fall inside `range`, in reading order.
    func matches(in text: String, within range: ClosedRange<CalendarDay>) -> [Match] {
        var found: [Match] = []

        func add(_ candidates: [CalendarDay?], at index: String.Index) {
            var plausible: [CalendarDay] = []
            for case let day? in candidates where range.contains(day) && !plausible.contains(day) {
                plausible.append(day)
            }
            guard let best = plausible.first else { return }
            found.append(Match(day: best, otherReading: plausible.dropFirst().first,
                               position: text.distance(from: text.startIndex, to: index)))
        }

        // 2027-01-08
        for match in text.matches(of: #/(?:^|[^\d])(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/#) {
            add([day(match.1, match.2, match.3)], at: match.range.lowerBound)
        }
        // 01/08/2027, 8.1.27
        for match in text.matches(of: #/(?:^|[^\d\/.\-])(\d{1,2})([-\/.])(\d{1,2})\2(\d{4}|\d{2})(?![\d\/])/#) {
            let monthDay = day(match.4, match.1, match.3)
            let dayMonth = day(match.4, match.3, match.1)
            add(dayFirst ? [dayMonth, monthDay] : [monthDay, dayMonth], at: match.range.lowerBound)
        }
        // Jan 8, 2027
        for match in text.matches(of: #/\b([a-z]{3,10})\.?\s*(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:de\s+|del\s+)?(\d{4}|\d{2})(?![\d:\/.])/#) {
            guard let month = Self.month(named: match.1) else { continue }
            add([day(match.3, "\(month)", match.2)], at: match.range.lowerBound)
        }
        // 8 Jan 2027, 08JAN27, 8 de enero de 2027
        for match in text.matches(of: #/(?:^|[^\d])(\d{1,2})(?:st|nd|rd|th)?[\s\-]*(?:de\s+)?([a-z]{3,10})\.?,?[\s\-']*(?:de\s+|del\s+)?(\d{4}|\d{2})(?![\d:])/#) {
            guard let month = Self.month(named: match.2) else { continue }
            add([day(match.3, "\(month)", match.1)], at: match.range.lowerBound)
        }
        return found.sorted { $0.position < $1.position }
    }

    private func day(_ year: Substring, _ month: some StringProtocol, _ day: Substring) -> CalendarDay? {
        guard let year = Int(year), let month = Int(month), let day = Int(day) else { return nil }
        return CalendarDay(year: year < 100 ? 2000 + year : year, month: month, day: day)
    }

    private static func month(named name: Substring) -> Int? {
        if let exact = monthNames.firstIndex(where: { $0.contains(String(name)) }) { return exact + 1 }
        return nil
    }

    private static let monthNames: [Set<String>] = [
        ["jan", "january", "ene", "enero"],
        ["feb", "february", "febrero"],
        ["mar", "march", "marzo"],
        ["apr", "april", "abr", "abril"],
        ["may", "mayo"],
        ["jun", "june", "junio"],
        ["jul", "july", "julio"],
        ["aug", "august", "ago", "agosto"],
        ["sep", "sept", "september", "septiembre", "setiembre"],
        ["oct", "october", "octubre"],
        ["nov", "november", "noviembre"],
        ["dec", "december", "dic", "diciembre"]
    ]
}
