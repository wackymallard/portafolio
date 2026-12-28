import CartKit
import SwiftUI

struct ItemEditor: View {
    let item: GroceryItem

    @Environment(ListStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var quantity: String
    @State private var requesters: String
    /// Nil until it's chosen by hand, so it follows the name.
    @State private var chosenAisle: Aisle?
    private let originalName: String

    init(item: GroceryItem) {
        self.item = item
        originalName = item.name
        _name = State(initialValue: item.name)
        _quantity = State(initialValue: item.quantity?.text ?? "")
        _requesters = State(initialValue: item.requesters.joined(separator: ", "))
    }

    var body: some View {
        NavigationStack {
            Form {
                // Left-aligned, so tapping the empty part of a field puts the cursor after the text.
                Section("Item") { TextField("Name", text: $name) }
                Section("Amount") { TextField("Such as 2 lb (optional)", text: $quantity) }
                Section("For") { TextField("Names (optional)", text: $requesters) }
                Section {
                    Picker("Aisle", selection: Binding(get: { aisle }, set: { chosenAisle = $0 })) {
                        ForEach(Aisle.allCases, id: \.self) { Label($0.title, systemImage: $0.symbol).tag($0) }
                    }
                } footer: {
                    Text("Cart Check remembers the aisle for next time.")
                }
                Section {
                    Button("Delete Item", role: .destructive) {
                        dismiss()
                        withAnimation { store.delete(item) }
                    }
                }
            }
            .navigationTitle("Edit Item")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save)
                        .disabled(String?(name).trimmed == nil)
                }
            }
        }
    }

    private var aisle: Aisle {
        chosenAisle ?? (name == originalName ? item.aisle : store.aisle(for: name))
    }

    private func save() {
        guard let name = String?(name).trimmed else { return }
        store.update(
            item, name: name, quantity: Quantity(text: quantity), aisle: aisle,
            requesters: requesters.split(separator: ",").compactMap { String?(String($0)).trimmed })
        dismiss()
    }
}
