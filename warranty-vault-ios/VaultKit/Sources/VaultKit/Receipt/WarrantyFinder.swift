/// Finds a warranty length in receipt text, such as "2 YEAR LIMITED WARRANTY" or "Garantía: 12 meses".
enum WarrantyFinder {
    static func term(in lines: [Phrase]) -> WarrantyTerm? {
        for (index, line) in lines.enumerated() {
            guard let keyword = line.words.firstIndex(where: keywords.contains) else { continue }
            // "No warranty", "sin garantía"
            if keyword > 0, ["NO", "WITHOUT", "SIN"].contains(line.words[keyword - 1]) { continue }
            if line.contains("LIFETIME") || line.contains("DE POR VIDA") { return .lifetime }
            if let term = nearestLength(to: keyword, in: line.words) { return term }
            // "WARRANTY:" with its length on the next line.
            if keyword == line.words.count - 1, index + 1 < lines.count,
                let term = nearestLength(to: 0, in: Array(lines[index + 1].words.prefix(3)))
            {
                return term
            }
        }
        return nil
    }

    private static let keywords: Set = [
        "WARRANTY", "WARRANTIES", "GUARANTEE", "GUARANTEED", "PROTECTION", "WTY", "SQTRADE", "SQUARETRADE", "APPLECARE", "ASURION", "GARANTIA", "PROTECCION",
    ]

    /// The length within six words of the keyword, so an unrelated "30 days" further along isn't picked up.
    private static func nearestLength(to keyword: Int, in words: [String]) -> WarrantyTerm? {
        var best: (distance: Int, term: WarrantyTerm)?
        for index in words.indices {
            guard let (value, unit) = length(at: index, in: words) else { continue }
            let distance = abs(index - keyword)
            if distance <= 6, distance < best?.distance ?? .max { best = (distance, .length(value, unit)) }
        }
        return best?.term
    }

    /// Reads "2 YEARS", "TWO YEARS", "2YR" or "2 (TWO) YEARS" starting at `index`.
    private static func length(at index: Int, in words: [String]) -> (Int, TimeUnit)? {
        let word = words[index]
        if let value = number(word), index + 1 < words.count {
            var next = index + 1
            if number(words[next]) == value, next + 1 < words.count { next += 1 }
            if let unit = units[words[next]] { return checked(value, unit) }
        }
        let digits = word.prefix(while: \.isNumber)
        if let value = Int(digits), let unit = units[String(word.dropFirst(digits.count))] {
            return checked(value, unit)
        }
        return nil
    }

    private static func checked(_ value: Int, _ unit: TimeUnit) -> (Int, TimeUnit)? {
        let longest =
            switch unit {
            case .day: 999
            case .month: 240
            case .year: 50
            }
        guard (1...longest).contains(value) else { return nil }
        return unit == .month && value.isMultiple(of: 12) ? (value / 12, .year) : (value, unit)
    }

    private static func number(_ word: String) -> Int? {
        Int(word) ?? numbers[word]
    }

    private static let numbers = [
        "ONE": 1, "TWO": 2, "THREE": 3, "FOUR": 4, "FIVE": 5, "SIX": 6, "SEVEN": 7, "TEN": 10, "TWELVE": 12,
        "NINETY": 90,
        "UN": 1, "UNO": 1, "DOS": 2, "TRES": 3, "CUATRO": 4, "CINCO": 5, "SEIS": 6, "DIEZ": 10, "DOCE": 12,
        "NOVENTA": 90,
    ]

    private static let units: [String: TimeUnit] = [
        "DAY": .day, "DAYS": .day, "DIA": .day, "DIAS": .day,
        "MONTH": .month, "MONTHS": .month, "MO": .month, "MOS": .month, "MES": .month, "MESES": .month,
        "YEAR": .year, "YEARS": .year, "YR": .year, "YRS": .year, "Y": .year, "ANO": .year, "ANOS": .year,
    ]
}
