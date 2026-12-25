import Foundation

/// A date printed on a receipt.
struct PrintedDate {
    let range: Range<String.Index>
    /// The day it means. Two entries when 03/04 could be 3 April or March 4, likeliest first.
    let readings: [CalendarDay]

    static func all(in text: String, dayFirst: Bool) -> [PrintedDate] {
        var found: [PrintedDate] = []
        func add(_ range: Range<String.Index>, _ readings: [CalendarDay?]) {
            let days = readings.compactMap { $0 }
            guard !days.isEmpty, !found.contains(where: { $0.range.overlaps(range) }) else { return }
            found.append(PrintedDate(range: range, readings: days))
        }

        for match in text.matches(of: yearFirst) {
            let (_, year, month, day) = match.output
            add(match.range, [CalendarDay(year: Int(year)!, month: Int(month)!, day: Int(day)!)])
        }
        for match in text.matches(of: numeric) {
            let (_, first, second, year) = match.output
            let (a, b, y) = (Int(first)!, Int(second)!, fullYear(year))
            let dayMonth = CalendarDay(year: y, month: b, day: a)
            let monthDay = CalendarDay(year: y, month: a, day: b)
            add(match.range, dayFirst ? [dayMonth, monthDay] : [monthDay, dayMonth])
        }
        for match in text.matches(of: dayThenMonthName) {
            let (_, day, name, year) = match.output
            guard let month = month(named: name) else { continue }
            add(match.range, [CalendarDay(year: fullYear(year), month: month, day: Int(day)!)])
        }
        for match in text.matches(of: monthNameThenDay) {
            let (_, name, day, year) = match.output
            guard let month = month(named: name) else { continue }
            add(match.range, [CalendarDay(year: fullYear(year), month: month, day: Int(day)!)])
        }
        return found.sorted { $0.range.lowerBound < $1.range.lowerBound }
    }

    private static func fullYear(_ digits: Substring) -> Int {
        let value = Int(digits)!
        return digits.count == 2 ? 2000 + value : value
    }

    /// Accepts short and full names in English and Spanish: "Jan", "Sept", "enero".
    private static func month(named name: Substring) -> Int? {
        let name = String(name).folded
        guard name.count >= 3 else { return nil }
        return monthNames.first { $0.name.hasPrefix(name) }?.month
    }

    private static let monthNames: [(name: String, month: Int)] = [
        "JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE",
        "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER",
        "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
        "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
    ].enumerated().map { ($1, $0 % 12 + 1) }

    // Swift can't yet prove a regex is safe to share between threads. These hold no state.
    private nonisolated(unsafe) static let yearFirst =
        /(?:^|\D)(20\d{2})[-\/.](\d{1,2})[-\/.](\d{1,2})(?!\d)/
    private nonisolated(unsafe) static let numeric =
        /(?:^|\D)(\d{1,2})\s?[-\/.]\s?(\d{1,2})\s?[-\/.]\s?(20\d{2}|\d{2})(?!\d|[-\/.]\d)/
    private nonisolated(unsafe) static let dayThenMonthName =
        /(?:^|\D)(\d{1,2})(?:st|nd|rd|th|ST|ND|RD|TH)?[\s\-\/.]*(?:[Dd][Ee]\s+)?(\p{L}{3,10})[\s\-\/.,']*(?:[Dd][Ee][Ll]?\s+)?(20\d{2}|\d{2})(?!\d|:)/
    private nonisolated(unsafe) static let monthNameThenDay =
        /(\p{L}{3,10})\.?\s*(\d{1,2})(?:st|nd|rd|th|ST|ND|RD|TH)?,?\s+(20\d{2})(?!\d)/
}
