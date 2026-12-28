import CartKit
import Foundation
import SwiftData
import Testing

@testable import CartCheck

@MainActor
struct ListStoreTests {
    private let container: ModelContainer
    private let defaults: UserDefaults
    private let store: ListStore

    init() throws {
        container = try ModelContainer(
            for: GroceryItem.self, MessageToCheck.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        defaults = UserDefaults(suiteName: UUID().uuidString)!
        store = ListStore(container: container, defaults: defaults)
    }

    /// The list as text, such as ["Milk × 2 (Ana)", "✓ Eggs"].
    private var list: [String] {
        store.items().map { item in
            (item.isInCart ? "✓ " : "") + item.name + (item.quantity.map { " × \($0.text)" } ?? "")
                + (item.requesters.isEmpty ? "" : " (\(item.requesters.joined(separator: ", ")))")
        }.sorted()
    }

    private var waiting: [MessageToCheck] { (try? container.mainContext.fetch(FetchDescriptor<MessageToCheck>())) ?? [] }

    private func item(_ name: String) throws -> GroceryItem {
        try #require(store.items().first { $0.name == name })
    }

    // MARK: Messages from Shortcuts

    @Test func groceriesGoStraightOnTheList() {
        let receipt = store.receive("Can you get milk and 2 loaves of bread?", from: "Ana")
        #expect(receipt == .init(added: ["Milk", "Bread"]))
        #expect(list == ["Bread × 2 loaves (Ana)", "Milk (Ana)"])
        #expect(waiting.isEmpty)
    }

    @Test func theSameMessageTwiceChangesNothing() {
        store.receive("Get 2 milk, eggs", from: "Ana")
        let receipt = store.receive("Get 2 milk, eggs", from: "Ana")
        #expect(receipt == .init(hadListedItems: true))
        #expect(list == ["Eggs (Ana)", "Milk × 2 (Ana)"])
    }

    @Test func twoPeopleAskingForTheSameThingShareARow() {
        store.receive("Need milk", from: "Ana")
        store.receive("get 3 milk please", from: "Ben")
        #expect(list == ["Milk × 3 (Ana, Ben)"])
    }

    @Test func amountsThatCannotBeComparedStaySeparate() {
        store.receive("get 1 gallon of milk", from: nil)
        store.receive("get 2 cartons of milk", from: nil)
        #expect(list == ["Milk × 1 gallon", "Milk × 2 cartons"])
    }

    @Test func uncertainMessagesWaitToBeChecked() {
        #expect(store.receive("Pick up the balloons", from: " Ana ") == .init(needsCheck: true))
        store.receive("Pick up the balloons", from: "Ana")
        #expect(list.isEmpty)
        #expect(waiting.map(\.text) == ["Pick up the balloons"])
        #expect(waiting.map(\.sender) == ["Ana"])
    }

    @Test func conversationLeavesNoTrace() {
        #expect(store.receive("Running late, love you", from: "Ana") == .init())
        #expect(list.isEmpty && waiting.isEmpty && store.recentSenders.isEmpty)
    }

    @Test func theShortcutsActionSaysWhatItDid() {
        #expect(AddFromMessageIntent.reply(to: .init(added: ["Milk"])) == "Added Milk.")
        #expect(AddFromMessageIntent.reply(to: .init(added: ["Milk"], needsCheck: true)) == "Added Milk. Open Cart Check to look at the rest.")
        #expect(AddFromMessageIntent.reply(to: .init(needsCheck: true)) == "Open Cart Check to look at this message.")
        #expect(AddFromMessageIntent.reply(to: .init(hadListedItems: true)) == "That's already on your list.")
        #expect(AddFromMessageIntent.reply(to: .init()) == "There are no groceries in that message.")
    }

    // MARK: Shopping

    @Test func askingAgainOnTheSameTripDoesNotBringItBack() throws {
        store.addTyped("milk")
        store.toggle(try item("Milk"))
        store.receive("get milk", from: "Ana")
        #expect(list == ["✓ Milk (Ana)"])
    }

    @Test func askingForMoreOnTheSameTripDoes() throws {
        store.addTyped("milk")
        store.toggle(try item("Milk"))
        store.receive("get 3 milk", from: nil)
        #expect(list == ["Milk × 3"])
    }

    @Test func askingAgainAfterAnEarlierTripStartsOver() throws {
        store.addTyped("5 milk")
        try item("Milk").cartedAt = Date().addingTimeInterval(-24 * 60 * 60)
        store.receive("get milk", from: nil)
        #expect(list == ["Milk"])
    }

    @Test func clearingTheCartKeepsTheRest() throws {
        store.addTyped("milk, eggs, bread")
        store.toggle(try item("Eggs"))
        store.clearCart()
        #expect(list == ["Bread", "Milk"])
        store.undo()
        #expect(list == ["Bread", "Milk", "✓ Eggs"])
        #expect(store.notice == nil)
    }

    // MARK: Adding and undoing

    @Test func effectsAreKnownBeforeAdding() {
        store.addTyped("2 milk, eggs")
        #expect(store.effect(of: GroceryRequest(name: "Bread")) == .adds)
        #expect(store.effect(of: GroceryRequest(name: "milk")) == .nothing)
        #expect(store.effect(of: GroceryRequest(name: "Milk", quantity: Quantity(amount: 3))) == .raises(from: Quantity(amount: 2)))
        #expect(store.effect(of: GroceryRequest(name: "Eggs", quantity: Quantity(amount: 1, unit: "dozen"))) == .raises(from: nil))
    }

    @Test func undoingAnAddAlsoLowersARaisedAmount() {
        store.addTyped("2 milk")
        store.add([GroceryRequest(name: "Milk", quantity: Quantity(amount: 4)), GroceryRequest(name: "Eggs")], from: "Ana")
        #expect(list == ["Eggs (Ana)", "Milk × 4 (Ana)"])
        store.undo()
        #expect(list == ["Milk × 2"])
    }

    @Test func thereIsNothingToUndoWhenNothingWasAdded() {
        store.addTyped("milk")
        store.addTyped("milk")
        #expect(store.notice?.message == "Already on your list")
        #expect(store.notice?.canUndo == false)
    }

    @Test func typedWordsAreNeverLost() {
        store.addTyped("asap")
        #expect(list == ["asap"])
        store.addTyped("   ")
        #expect(list == ["asap"])
    }

    @Test func aChosenAisleIsRemembered() throws {
        store.addTyped("za'atar")
        let item = try item("Za'atar")
        #expect(item.aisle == .other)
        store.update(item, name: item.name, quantity: nil, aisle: .pantry, requesters: [])
        store.delete(item)
        store.addTyped("2 za'atar")
        #expect(try self.item("Za'atar").aisle == .pantry)
    }

    @Test func recentSendersComeLatestFirst() {
        for name in ["Ana", "Ben", "Cam", "Dee", "Eli", "Ben"] { store.receive("milk", from: name) }
        #expect(store.recentSenders == ["Ben", "Eli", "Dee", "Cam"])
    }

    @Test func theListSurvivesReopening() throws {
        let url = URL.temporaryDirectory.appending(path: "\(UUID().uuidString).store")
        func open() throws -> ListStore {
            let container = try ModelContainer(
                for: GroceryItem.self, MessageToCheck.self, configurations: ModelConfiguration(url: url))
            return ListStore(container: container, defaults: defaults)
        }
        try autoreleasepool { _ = try open().receive("get 2 loaves of bread", from: "Ana") }
        // An item can only be read while its store is open.
        let reopened = try open()
        try withExtendedLifetime(reopened) {
            let bread = try #require(reopened.items().first)
            #expect(bread.name == "Bread")
            #expect(bread.quantity == Quantity(amount: 2, unit: "loaf"))
            #expect(bread.aisle == .bakery)
            #expect(bread.requesters == ["Ana"])
        }
    }
}
