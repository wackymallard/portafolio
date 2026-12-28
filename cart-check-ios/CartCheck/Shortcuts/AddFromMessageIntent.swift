import AppIntents
import CartKit

/// The action a Shortcuts automation runs when a text message arrives. iOS doesn't let apps read
/// messages themselves, so this is how one gets here without copying and pasting.
struct AddFromMessageIntent: AppIntent {
    static let title: LocalizedStringResource = "Add Groceries from a Message"
    static let description = IntentDescription(
        "Finds the groceries a text message asks for and adds them to your list. Other messages are ignored.")

    @Parameter(
        title: "Message", description: "The text of the message.",
        inputOptions: String.IntentInputOptions(multiline: true), requestValueDialog: "What do you need?",
        inputConnectionBehavior: .connectToPreviousIntentResult)
    var message: String

    @Parameter(title: "From", description: "Who the message is from, so the list can show who asked.")
    var sender: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Add groceries from \(\.$message)") {
            \.$sender
        }
    }

    @Dependency private var store: ListStore

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: "\(Self.reply(to: store.receive(message, from: sender)))")
    }

    static func reply(to receipt: ListStore.Receipt) -> String {
        let added = receipt.added.formatted(.list(type: .and))
        return switch (receipt.added.isEmpty, receipt.needsCheck) {
        case (false, false): "Added \(added)."
        case (false, true): "Added \(added). Open Cart Check to look at the rest."
        case (true, true): "Open Cart Check to look at this message."
        case (true, false): receipt.hadListedItems ? "That's already on your list." : "There are no groceries in that message."
        }
    }
}

struct CartCheckShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddFromMessageIntent(),
            phrases: ["Add to \(.applicationName)", "Add groceries to \(.applicationName)", "Add groceries with \(.applicationName)"],
            shortTitle: "Add Groceries",
            systemImageName: "cart.badge.plus")
    }
}
