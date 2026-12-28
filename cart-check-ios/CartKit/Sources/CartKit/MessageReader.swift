import Foundation

/// Finds the groceries a text message asks for, in English or Spanish.
///
/// The message is read clause by clause. Phrases such as "can you get", "we already have" and "on your way home"
/// (see `MessageWords`) say whether the words after them are being asked for, and what's left between commas and
/// "and"s is taken as an item. Known groceries (see `Groceries`) are trusted. Anything else is marked uncertain
/// unless the words around it make it clearly part of a list.
public enum MessageReader {
    public static func read(_ message: String) -> [GroceryRequest] {
        read(message, isTypedList: false)
    }

    /// For text typed straight into the list, where everything is meant to be an item.
    public static func readList(_ text: String) -> [GroceryRequest] {
        read(text, isTypedList: true)
    }

    private static func read(_ message: String, isTypedList: Bool) -> [GroceryRequest] {
        var reading = Reading(message: message, isTypedList: isTypedList)
        reading.read(MessageLine.all(in: message))
        return reading.requests
    }
}

// MARK: Lines

private struct MessageLine {
    var tokens: [Token]
    /// Only known for copied chats that name the sender of each message.
    var sender: String?
    /// Part of a list, with bullets or with one item per line.
    var isListed: Bool

    static func all(in message: String) -> [MessageLine] {
        var lines: [MessageLine] = []
        var sender: String?
        for line in message.split(whereSeparator: \.isNewline) {
            // Copied chats contain invisible direction marks and attachment placeholders.
            var text = String(line.filter { !["\u{200E}", "\u{200F}", "\u{FFFC}"].contains($0) })
                .trimmingCharacters(in: .whitespaces)
            // "[12/28/26, 10:32:15 AM] Ana: Milk" and "12/28/26, 10:32 - Ana: Milk"
            if let match = text.wholeMatch(
                of: /\[?\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4},?\s\d{1,2}:\d{2}[^\]\-]{0,12}(?:\]|\s-)\s([^:]{1,40}):\s(.*)/)
            {
                sender = String(match.output.1)
                text = String(match.output.2)
            }
            // Reactions arrive as text from some phones: Liked “Can you get milk?”
            if text.prefixMatch(of: /(?:Loved|Liked|Disliked|Laughed at|Emphasized|Questioned|Reacted \S+ to)\s["“]/) != nil {
                continue
            }
            text = text.replacing(/https?:\/\/\S+/, with: " ")
            var isListed = false
            if let bullet = text.prefixMatch(of: /(?:[\-–—*•·◦▪☐☑✓✔□○●➤]\s*|\d{1,2}[.)]\s+)(?:\[[ xX]?\]\s*)?|\[[ xX]?\]\s*/) {
                text.removeSubrange(bullet.range)
                isListed = true
            }
            lines.append(MessageLine(tokens: Token.all(in: text), sender: sender, isListed: isListed))
        }

        let entries = lines.indices.filter { lines[$0].looksLikeListEntry }
        if entries.count >= 2, entries.contains(where: { Groceries.match(lines[$0].words) != nil }) {
            for index in entries { lines[index].isListed = true }
        }
        return lines
    }

    var words: [Token] { tokens.filter { $0.kind == .word } }

    private var looksLikeListEntry: Bool {
        let words = words
        return (1...6).contains(words.count) && !tokens.dropLast().contains { $0.kind == .stop }
            && !words.contains { MessageWords.conversation.contains($0.key) || MessageWords.spanishConversation.contains($0.key) }
            && MessageWords.english.match(words[...]) == nil
    }
}

// MARK: Reading

private struct Reading {
    /// What the words being read are for.
    enum Mode {
        case neutral, wanted, unwanted, aside
    }

    struct Candidate {
        var request: GroceryRequest
        var isKnown: Bool
        var mode: Mode
    }

    let isTypedList: Bool
    let isSpanish: Bool
    /// ALL CAPS is changed to lowercase, but "BBQ sauce" stays as it is.
    let isShouting: Bool
    var requests: [GroceryRequest] = []

    init(message: String, isTypedList: Bool) {
        self.isTypedList = isTypedList
        let words = Set(Token.words(in: message).map(\.key))
        isSpanish =
            !words.isDisjoint(with: MessageWords.spanishOnly) || words.intersection(MessageWords.spanishHints).count >= 2
        isShouting = !message.contains(where: \.isLowercase) && message.filter(\.isLetter).count > 3
    }

    mutating func read(_ lines: [MessageLine]) {
        var followsHeading = false
        for line in lines {
            for tokens in line.tokens.split(whereSeparator: { $0.kind == .stop }) {
                let start: Mode = followsHeading || line.isListed || isTypedList ? .wanted : .neutral
                var sentence = Sentence(isSpanish: isSpanish, isShouting: isShouting, mode: start)
                sentence.read(tokens)
                // "Groceries:" on its own line says what the lines below it are.
                followsHeading = sentence.isHeading || (followsHeading && !sentence.found.isEmpty)
                keep(sentence.found, isListed: line.isListed || isTypedList, sender: line.sender)
            }
        }
    }

    private mutating func keep(_ found: [Candidate], isListed: Bool, sender: String?) {
        let neutral = found.filter { $0.mode == .neutral }
        let hasKnownRequest = found.contains { $0.mode == .wanted && $0.isKnown }
        for candidate in found {
            var request = candidate.request
            request.requester = sender
            switch candidate.mode {
            case .aside:
                continue
            case .unwanted:
                // "Actually we have eggs" takes back an earlier "eggs".
                requests.removeAll { $0.key == request.key }
                continue
            case .neutral:
                // Nobody asked, so an unknown word only counts between known ones: "milk, za'atar, eggs".
                let isAmongKnown = neutral.count >= 2 && neutral.filter(\.isKnown).count * 2 >= neutral.count
                guard candidate.isKnown || isListed || isAmongKnown else { continue }
            case .wanted:
                request.isCertain = candidate.isKnown || isListed || hasKnownRequest || request.quantity?.unit != nil
            }
            add(request)
        }
    }

    private mutating func add(_ request: GroceryRequest) {
        if let index = requests.firstIndex(where: {
            $0.key == request.key && Quantity.areComparable($0.quantity, request.quantity)
        }) {
            requests[index].quantity = Quantity.larger(requests[index].quantity, request.quantity)
            requests[index].isCertain = requests[index].isCertain || request.isCertain
        } else {
            requests.append(request)
        }
    }
}

// MARK: Sentences

private struct Sentence {
    typealias Mode = Reading.Mode
    typealias Candidate = Reading.Candidate

    let isSpanish: Bool
    let isShouting: Bool
    var mode: Mode
    /// Ends with a colon, so what follows is a list.
    var isHeading = false
    var found: [Candidate] = []

    private var segment: [Token] = []
    /// Skipping words that aren't about what to buy, up to the next comma.
    private var isDetour = false
    /// After "Milk:" or "Milk -", where "whole" describes the milk.
    private var isDetail = false
    private var modeBeforeBut: Mode?
    /// The first item may be who the message is to: "Honey, can you get milk?"
    private var startsWithName = false

    init(isSpanish: Bool, isShouting: Bool, mode: Mode) {
        self.isSpanish = isSpanish
        self.isShouting = isShouting
        self.mode = mode
    }

    mutating func read(_ sentence: ArraySlice<Token>) {
        var rest = sentence
        while let token = rest.first {
            if let name = MessageWords.unbreakable.match(rest) {
                if !isDetour {
                    segment += rest.prefix(name.count).map {
                        var word = $0
                        word.isInsideName = true
                        return word
                    }
                }
                rest = rest.dropFirst(name.count)
                continue
            }
            if let cue = cue(at: rest), !(token.key == "that" && segment.allSatisfy { isFiller($0.key) }) {
                follow(cue.value, word: token.key)
                rest = rest.dropFirst(cue.count)
                continue
            }
            rest = rest.dropFirst()
            switch token.kind {
            case .comma:
                endSegment()
                isDetour = false
            case .dash:
                endSegment()
                isDetour = false
                isDetail = true
            case .colon:
                readColon(before: rest)
            case .word where ["for", "para"].contains(token.key) && (segment.isEmpty || startsWithCapital(rest.first)):
                // "For tacos" or "cake for Ana"
                isDetour = true
            case .word, .emoji, .note:
                if !isDetour { segment.append(token) }
            case .stop:
                break
            }
        }
        endSegment()
        if startsWithName, found.count > 1 { found.removeFirst() }
    }

    private func startsWithCapital(_ token: Token?) -> Bool {
        !isShouting && token?.kind == .word && token?.text.first?.isUppercase == true
    }

    private func cue(at tokens: ArraySlice<Token>) -> (value: MessageWords.Cue, count: Int)? {
        let english = MessageWords.english.match(tokens)
        guard isSpanish, let spanish = MessageWords.spanish.match(tokens) else { return english }
        guard let english, english.count > spanish.count else { return spanish }
        return english
    }

    private mutating func follow(_ cue: MessageWords.Cue, word: String) {
        endSegment()
        let isFirstItem = found.count == 1 && found[0].mode == .neutral && found[0].request.quantity == nil
        if isFirstItem, !found[0].request.name.contains(" ") {
            if cue == .opening || (cue == .wanted && MessageWords.petNames.contains(found[0].request.name.lowercased())) {
                startsWithName = true
            }
        }

        let previousMode = modeBeforeBut
        modeBeforeBut = nil
        if cue != .softJoin { isDetour = false }
        switch cue {
        case .wanted: mode = .wanted
        case .unwanted:
            // "We have eggs but no milk" asks for milk. "Burgers but no onions" doesn't ask for onions.
            mode = previousMode == .unwanted && word == "no" ? .wanted : .unwanted
        case .opening: mode = .neutral
        case .aside: mode = .aside
        case .detour: isDetour = true
        case .join, .softJoin: break
        case .but:
            modeBeforeBut = mode
            if mode != .wanted { mode = .neutral }
        }
    }

    private mutating func readColon(before rest: ArraySlice<Token>) {
        let next = rest.prefix { $0.kind != .comma }.filter { $0.kind == .word }
        let isDescribed = Groceries.match(segment.filter { $0.kind == .word }) != nil
        if !next.isEmpty, Quantity.whole(next) != nil || (isDescribed && Groceries.match(next) == nil) {
            // "Eggs: 2 dozen" or "Milk: whole"
            endSegment()
            isDetail = true
        } else {
            // "Groceries: milk, eggs"
            segment = []
            if mode != .unwanted { mode = .wanted }
            isHeading = rest.isEmpty
        }
        isDetour = false
    }

    // MARK: Items

    private mutating func endSegment() {
        defer {
            segment = []
            isDetail = false
        }
        guard !segment.isEmpty else { return }
        let words = segment.filter { $0.kind == .word }
        let emoji = segment.filter { $0.kind == .emoji }.map(\.text)
        if words.isEmpty || (!emoji.isEmpty && Quantity.whole(words) != nil) {
            readEmoji(emoji, quantity: Quantity.whole(words))
        } else {
            var items = separated(words)
            let last = items.removeLast()
            for item in items { readItem(item, notes: []) }
            readItem(last, notes: segment.filter { $0.kind == .note }.map(\.text))
        }
    }

    /// Splits "milk eggs bread", which is also how dictated messages arrive. "Chicken noodle soup" stays together.
    private func separated(_ words: [Token]) -> [[Token]] {
        var items: [[Token]] = []
        var rest = words
        while let first = Groceries.firstMatch(rest), let next = Groceries.firstMatch(Array(rest[first.upperBound...])) {
            let name = rest[first].map(\.key).joined(separator: " ")
            let isPlural = name.hasSuffix("s") && !name.hasSuffix("ss") && !name.hasSuffix("us")
            let between = rest[first.upperBound...].prefix(next.lowerBound)
            let following = Groceries.stem(rest[first.upperBound + next.upperBound - 1].key)
            guard isPlural || MessageWords.staples.contains(name), !MessageWords.describedByNameBefore.contains(following),
                !between.contains(where: { MessageWords.connectors.contains($0.key) || isConversation($0) })
            else { break }
            items.append(Array(rest[..<first.upperBound]))
            rest = Array(rest[first.upperBound...])
        }
        return items + [rest]
    }

    private mutating func readEmoji(_ emoji: [String], quantity: Quantity?) {
        for (index, symbol) in emoji.enumerated() where index == 0 || emoji[index - 1] != symbol {
            guard let name = Groceries.name(forEmoji: symbol) else { continue }
            let count = emoji[index...].prefix { $0 == symbol }.count
            let repeated = count > 1 ? Quantity(amount: Double(count)) : nil
            append(name, quantity: quantity ?? repeated, isKnown: true)
        }
    }

    private mutating func readItem(_ allWords: [Token], notes: [String]) {
        var words = allWords[...]
        var quantity = takeStart(of: &words)
        if words.isEmpty {
            guard let quantity else { return }
            if !isDetail, quantity.unit != nil, let last = allWords.last, Groceries.match([last]) != nil {
                // "6 rolls" and "20 cups" are things to buy, not amounts.
                append(last.text, quantity: Quantity(amount: quantity.amount), isKnown: true)
            } else if !found.isEmpty, found[found.count - 1].request.quantity == nil {
                // "Strawberries, get 2"
                found[found.count - 1].request.quantity = quantity
            }
            return
        }

        if words.contains(where: isConversation) || words.count > 6 {
            // Something was said around the name: "that bread you got last time".
            guard mode != .neutral else { return }
            let runs = words.split(whereSeparator: isConversation)
            guard var run = runs.first(where: { Groceries.match(Array($0)) != nil }), run.count <= 6 else { return }
            let start = takeStart(of: &run)
            quantity = quantity ?? start
            words = run
        }
        // "Get the kids some snacks"
        if let some = words.dropFirst().lastIndex(where: { $0.key == "some" }),
            Groceries.match(Array(words[(some + 1)...])) != nil
        {
            words = words[(some + 1)...]
        }

        if quantity == nil, let end = Quantity.trailing(words) {
            quantity = end.quantity
            words = words.dropLast(end.count)
        }
        var details: [String] = []
        for note in notes {
            let noteWords = Token.words(in: note)
            if quantity == nil, let whole = Quantity.whole(noteWords) {
                quantity = whole
            } else if noteWords.count <= 6, !noteWords.contains(where: isConversation) {
                details.append(note)
            }
        }
        while words.count > 1, let last = words.last, !last.isInsideName, MessageWords.danglers.contains(last.key),
            !(last.key == "up" && words.dropLast().last?.key == "7")
        {
            words.removeLast()
        }

        let isKnown = Groceries.match(Array(words)) != nil
        if !isKnown {
            guard let last = words.last, !MessageWords.errands.contains(last.key), words.count <= 5,
                words.map(\.text).joined().filter(\.isLetter).count >= 2
            else { return }
        }
        let name = words.map(\.text).joined(separator: " ")
        if isDetail, !isKnown, quantity == nil, let index = found.indices.last, found[index].isKnown {
            found[index].request.name += " (\(name))"
            return
        }
        append(([name] + details.map { "(\($0))" }).joined(separator: " "), quantity: quantity, isKnown: isKnown)
    }

    private mutating func append(_ name: String, quantity: Quantity?, isKnown: Bool) {
        let name = isShouting ? name.lowercased() : name
        let request = GroceryRequest(name: name.prefix(1).uppercased() + name.dropFirst(), quantity: quantity)
        found.append(Candidate(request: request, isKnown: isKnown, mode: mode))
    }

    /// Removes "some more" and "2 bags of" from the start, and returns the quantity if there was one.
    private func takeStart(of words: inout ArraySlice<Token>) -> Quantity? {
        var quantity: Quantity?
        while let first = words.first {
            if quantity == nil, let start = Quantity.leading(words) {
                quantity = start.quantity
                words = words.dropFirst(start.count)
            } else if !first.isInsideName, isFiller(first.key),
                !MessageWords.namesAfterArticles.contains(words.dropFirst().first?.key ?? "")
            {
                words = words.dropFirst()
            } else {
                break
            }
        }
        return quantity
    }

    private func isFiller(_ word: String) -> Bool {
        MessageWords.fillers.contains(word) || (isSpanish && MessageWords.spanishFillers.contains(word))
    }

    private func isConversation(_ word: Token) -> Bool {
        if word.isInsideName || word.text.lowercased() == "té" { return false }
        return MessageWords.conversation.contains(word.key)
            || (isSpanish && MessageWords.spanishConversation.contains(word.key))
            // Prices, times and phone numbers.
            || word.key.hasPrefix("$") || word.key.contains(":") || word.key.wholeMatch(of: /\d{1,2}[ap]m|\d{4,}/) != nil
    }
}
