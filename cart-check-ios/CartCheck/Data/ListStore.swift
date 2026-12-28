import CartKit
import Foundation
import SwiftData
import SwiftUI

/// Every change to the list goes through here.
@MainActor
@Observable
final class ListStore {
    /// What adding a request would do to the list as it is now.
    enum Effect: Equatable {
        case adds
        case nothing
        /// It's on the list, but this asks for more.
        case raises(from: Quantity?)
    }

    /// What came of a message that arrived through Shortcuts.
    struct Receipt: Equatable {
        var added: [String] = []
        /// It asked for things that were on the list before.
        var hadListedItems = false
        /// The message was kept for a person to look at.
        var needsCheck = false
    }

    /// Says what just happened, and can take it back.
    struct Notice: Equatable {
        let id = UUID()
        let message: String
        /// The list as it was before, or nil if nothing changed.
        fileprivate var itemsBefore: [GroceryItem.Values]?
        var canUndo: Bool { itemsBefore != nil }

        static func == (first: Notice, second: Notice) -> Bool { first.id == second.id }
    }

    var notice: Notice?
    var saveError: String?

    /// Kept because a context stops working when nothing else holds on to its container.
    @ObservationIgnored private let container: ModelContainer
    @ObservationIgnored private let defaults: UserDefaults
    private var context: ModelContext { container.mainContext }

    /// Something ticked off longer ago than this belongs to an earlier trip, so asking for it again means it's needed again.
    private static let tripLength: TimeInterval = 4 * 60 * 60

    init(container: ModelContainer, defaults: UserDefaults) {
        self.container = container
        self.defaults = defaults
    }

    // MARK: Adding

    func add(_ requests: [GroceryRequest], from sender: String? = nil) {
        guard !requests.isEmpty else { return }
        let before = items().map(\.values)
        let names = insert(requests, from: sender)
        remember(sender: sender)
        notice =
            switch names.count {
            case 0: Notice(message: requests.count == 1 ? "Already on your list" : "All of these are already on your list")
            case 1: Notice(message: "Added \(names[0])", itemsBefore: before)
            default: Notice(message: "Added \(names.count) items", itemsBefore: before)
            }
        save()
    }

    /// Adds what was typed into the add field, which can be several things at once.
    func addTyped(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        let requests = MessageReader.readList(text)
        // Someone who types it wants it, even if it can't be made sense of.
        add(requests.isEmpty ? [GroceryRequest(name: text)] : requests)
    }

    /// Takes a message from Shortcuts, where nobody is looking at the screen.
    @discardableResult
    func receive(_ message: String, from sender: String?) -> Receipt {
        let sender = sender.trimmed
        let requests = MessageReader.read(message)
        var receipt = Receipt()
        let certain = requests.filter(\.isCertain)
        if !certain.isEmpty {
            receipt.added = insert(certain, from: sender)
            receipt.hadListedItems = receipt.added.count < certain.count
            remember(sender: sender)
        }
        if certain.count < requests.count {
            receipt.needsCheck = true
            let waiting = (try? context.fetch(FetchDescriptor<MessageToCheck>())) ?? []
            if !waiting.contains(where: { $0.text == message && $0.sender == sender }) {
                context.insert(MessageToCheck(text: message, sender: sender))
            }
        }
        if !requests.isEmpty { save() }
        return receipt
    }

    func effect(of request: GroceryRequest) -> Effect {
        guard let item = listed(request, in: items()) else { return .adds }
        let quantity = Quantity.larger(item.quantity, request.quantity)
        return quantity == item.quantity ? .nothing : .raises(from: item.quantity)
    }

    /// Returns the names of what was added or raised.
    private func insert(_ requests: [GroceryRequest], from sender: String?) -> [String] {
        var items = items()
        var changed: [String] = []
        for request in requests {
            let requester = request.requester ?? sender.trimmed
            if let item = listed(request, in: items) {
                if let requester, !item.requesters.contains(requester) { item.requesters.append(requester) }
                let quantity = Quantity.larger(item.quantity, request.quantity)
                guard quantity != item.quantity else { continue }
                item.quantity = quantity
                item.cartedAt = nil
            } else {
                // Bought on an earlier trip and needed again.
                for old in items where old.isInCart && old.key == request.key { context.delete(old) }
                let item = GroceryItem(
                    .init(
                        name: request.name, quantity: request.quantity, aisle: aisle(for: request.name),
                        requesters: requester.map { [$0] } ?? []))
                context.insert(item)
                items = items.filter { !($0.isInCart && $0.key == request.key) } + [item]
            }
            changed.append(request.name)
        }
        return changed
    }

    /// The item that already covers a request, if there is one.
    private func listed(_ request: GroceryRequest, in items: [GroceryItem]) -> GroceryItem? {
        items.first { item in
            item.key == request.key && Quantity.areComparable(item.quantity, request.quantity)
                && (item.cartedAt.map { $0.timeIntervalSinceNow > -Self.tripLength } ?? true)
        }
    }

    // MARK: Changing

    func toggle(_ item: GroceryItem) {
        item.cartedAt = item.isInCart ? nil : Date()
        // An older undo would also bring back what was ticked off since.
        notice = nil
        save()
    }

    func update(_ item: GroceryItem, name: String, quantity: Quantity?, aisle: Aisle, requesters: [String]) {
        item.name = name
        item.quantity = quantity
        item.requesters = requesters
        item.aisle = aisle
        learn(aisle, for: name)
        notice = nil
        save()
    }

    func delete(_ item: GroceryItem) {
        remove([item], message: "Deleted \(item.name)")
    }

    func clearCart() {
        let bought = items().filter(\.isInCart)
        remove(bought, message: bought.count == 1 ? "Cleared 1 item" : "Cleared \(bought.count) items")
    }

    func clearEverything() {
        remove(items(), message: "Cleared the list")
    }

    func discard(_ message: MessageToCheck) {
        context.delete(message)
        save()
    }

    func undo() {
        guard let before = notice?.itemsBefore else { return }
        notice = nil
        let current = items()
        for item in current where !before.contains(where: { $0.id == item.id }) { context.delete(item) }
        for values in before {
            if let item = current.first(where: { $0.id == values.id }) {
                item.apply(values)
            } else {
                context.insert(GroceryItem(values))
            }
        }
        save()
    }

    private func remove(_ removed: [GroceryItem], message: String) {
        notice = Notice(message: message, itemsBefore: items().map(\.values))
        for item in removed { context.delete(item) }
        save()
    }

    // MARK: Remembering

    /// The aisle someone chose for this before, or else the app's own guess.
    func aisle(for name: String) -> Aisle {
        let learned = defaults.dictionary(forKey: "aisles") as? [String: String] ?? [:]
        return learned[GroceryRequest.key(for: name)].flatMap(Aisle.init(rawValue:)) ?? Aisle(for: name)
    }

    private func learn(_ aisle: Aisle, for name: String) {
        guard aisle != self.aisle(for: name) else { return }
        var learned = defaults.dictionary(forKey: "aisles") as? [String: String] ?? [:]
        learned[GroceryRequest.key(for: name)] = aisle.rawValue
        defaults.set(learned, forKey: "aisles")
    }

    /// People who sent requests lately, the latest first.
    var recentSenders: [String] { defaults.stringArray(forKey: "senders") ?? [] }

    private func remember(sender: String?) {
        guard let sender = sender.trimmed else { return }
        defaults.set(Array(([sender] + recentSenders.filter { $0 != sender }).prefix(4)), forKey: "senders")
    }

    // MARK: Storage

    func items() -> [GroceryItem] {
        (try? context.fetch(FetchDescriptor<GroceryItem>(sortBy: [SortDescriptor(\.addedAt)]))) ?? []
    }

    private func save() {
        do {
            try context.save()
        } catch {
            saveError = error.localizedDescription
        }
    }

    #if DEBUG
        func sampleCart(_ names: [String]) {
            for item in items() where names.contains(item.name) { item.cartedAt = Date() }
            save()
        }
    #endif
}

extension String? {
    /// Nil when there's nothing but spaces.
    var trimmed: String? {
        let text = self?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return text.isEmpty ? nil : text
    }
}
