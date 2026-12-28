import CartKit
import SwiftData
import SwiftUI

/// The shopping list, which is the whole app apart from the sheets it opens.
struct ListView: View {
    /// A message on its way to the list.
    struct Review: Identifiable {
        let id = UUID()
        var text: String
        var sender: String?
        /// Set when the message was waiting to be checked.
        var waiting: MessageToCheck?
    }

    @Environment(ListStore.self) private var store
    @Query(sort: \GroceryItem.addedAt) private var items: [GroceryItem]
    @Query(sort: \MessageToCheck.receivedAt) private var messages: [MessageToCheck]
    @State private var review: Review?
    @State private var itemToEdit: GroceryItem?
    @State private var isShowingAutomation = false

    var body: some View {
        NavigationStack {
            List {
                messagesToCheck
                if !inCart.isEmpty { progress }
                ForEach(aisles, id: \.aisle) { aisle, items in
                    Section {
                        ForEach(items) { row($0) }
                    } header: {
                        Heading(title: aisle.title, symbol: aisle.symbol)
                    }
                }
                cart
            }
            .overlay {
                if items.isEmpty && messages.isEmpty { emptyState }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    NoticeBanner()
                    AddBar { review = Review(text: $0) }
                }
            }
            .navigationTitle("Cart Check")
            .toolbar { menu }
        }
        .sheet(item: $review) { ReviewView(review: $0) }
        .sheet(item: $itemToEdit) { ItemEditor(item: $0) }
        .sheet(isPresented: $isShowingAutomation) { AutomationGuide() }
        .alert(
            "Your change wasn't saved",
            isPresented: Binding(get: { store.saveError != nil }, set: { if !$0 { store.saveError = nil } })
        ) {
            Button("OK") {}
        } message: {
            Text(store.saveError ?? "")
        }
    }

    // MARK: Contents

    private var inCart: [GroceryItem] {
        items.filter(\.isInCart).sorted { $0.cartedAt! > $1.cartedAt! }
    }

    private var aisles: [(aisle: Aisle, items: [GroceryItem])] {
        let grouped = Dictionary(grouping: items.filter { !$0.isInCart }, by: \.aisle)
        return Aisle.allCases.compactMap { aisle in grouped[aisle].map { (aisle, $0) } }
    }

    private func row(_ item: GroceryItem) -> some View {
        ItemRow(item: item) {
            withAnimation { store.toggle(item) }
        }
        .swipeActions(edge: .trailing) {
            Button("Delete", systemImage: "trash", role: .destructive) { withAnimation { store.delete(item) } }
            Button("Edit", systemImage: "pencil") { itemToEdit = item }
        }
        .contextMenu {
            Button("Edit", systemImage: "pencil") { itemToEdit = item }
            Button("Delete", systemImage: "trash", role: .destructive) { withAnimation { store.delete(item) } }
        }
    }

    @ViewBuilder private var messagesToCheck: some View {
        if !messages.isEmpty {
            Section("Messages to Check") {
                ForEach(messages) { message in
                    Button {
                        review = Review(text: message.text, sender: message.sender, waiting: message)
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(message.sender ?? "Message").font(.headline)
                            Text(message.text)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                        }
                        .foregroundStyle(Color.primary)
                    }
                    .swipeActions {
                        Button("Delete", systemImage: "trash", role: .destructive) { withAnimation { store.discard(message) } }
                    }
                }
            }
        }
    }

    private var progress: some View {
        Section {
            if inCart.count == items.count {
                HStack {
                    Label("You've got everything", systemImage: "checkmark.seal.fill")
                        .foregroundStyle(.tint)
                        .fontWeight(.semibold)
                    Spacer()
                    Button("Clear List") { withAnimation { store.clearCart() } }
                        .buttonStyle(.borderless)
                }
            } else {
                ProgressView(value: Double(inCart.count), total: Double(items.count)) {
                    Text("\(inCart.count) of \(items.count) in the cart")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                .padding(.vertical, 4)
            }
        }
    }

    @ViewBuilder private var cart: some View {
        if !inCart.isEmpty {
            Section {
                ForEach(inCart) { row($0) }
            } header: {
                HStack {
                    Heading(title: "In the Cart", symbol: "cart")
                    Spacer()
                    if inCart.count < items.count {
                        Button("Clear") { withAnimation { store.clearCart() } }
                            .font(.subheadline)
                            .accessibilityLabel("Clear what's in the cart")
                    }
                }
            }
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("Nothing to buy", systemImage: "cart")
        } description: {
            Text("Copy a text message that asks for groceries, then tap Paste below.")
        } actions: {
            Button("Add Messages Automatically") { isShowingAutomation = true }
        }
    }

    private var menu: some View {
        Menu("More", systemImage: "ellipsis.circle") {
            ShareLink("Share List", item: shareText)
                .disabled(inCart.count == items.count)
            Button("Add Messages Automatically", systemImage: "bolt") { isShowingAutomation = true }
            Button("Clear Everything", systemImage: "trash", role: .destructive) {
                withAnimation { store.clearEverything() }
            }
            .disabled(items.isEmpty)
        }
    }

    /// One item per line, which another copy of the app can read back.
    private var shareText: String {
        aisles.flatMap(\.items)
            .map { item in "- \(item.name)" + (item.quantity.map { " (\($0.text))" } ?? "") }
            .joined(separator: "\n")
    }
}

/// Lines up with the items below it, however wide its icon is.
private struct Heading: View {
    let title: String
    let symbol: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: "circle")
                .font(.title2)
                .hidden()
                .overlay { Image(systemName: symbol) }
                .accessibilityHidden(true)
            Text(title)
        }
    }
}

private struct ItemRow: View {
    let item: GroceryItem
    let toggle: () -> Void

    var body: some View {
        // The whole row is the button, because it gets tapped with one hand while pushing a cart.
        Button(action: toggle) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: item.isInCart ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(item.isInCart ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                VStack(alignment: .leading, spacing: 2) {
                    title
                    if !item.requesters.isEmpty {
                        Text("For \(item.requesters.formatted(.list(type: .and)))")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: item.isInCart)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            [item.name, item.quantity?.text, item.requesters.isEmpty ? nil : "for \(item.requesters.formatted(.list(type: .and)))"]
                .compactMap(\.self).joined(separator: ", "))
        .accessibilityValue(item.isInCart ? "In the cart" : "Not in the cart")
        .accessibilityAddTraits(.isButton)
    }

    private var title: Text {
        let name = Text(item.name)
            .strikethrough(item.isInCart)
            .foregroundStyle(item.isInCart ? .secondary : .primary)
        guard let quantity = item.quantity else { return name }
        return name + Text("  \(quantity.text)").foregroundStyle(.secondary)
    }
}

extension Aisle {
    var symbol: String {
        switch self {
        case .produce: "carrot"
        case .bakery: "birthday.cake"
        case .meat: "fish"
        case .dairy: "refrigerator"
        case .pantry: "cabinet"
        case .snacks: "popcorn"
        case .drinks: "waterbottle"
        case .household: "bubbles.and.sparkles"
        case .health: "cross.case"
        case .baby: "stroller"
        case .pets: "pawprint"
        case .frozen: "snowflake"
        case .other: "basket"
        }
    }
}
