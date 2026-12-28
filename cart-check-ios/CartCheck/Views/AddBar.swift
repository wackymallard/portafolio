import SwiftUI

/// Where everything enters the list: type an item, or paste a message.
struct AddBar: View {
    let onPaste: (String) -> Void

    @Environment(ListStore.self) private var store
    @State private var text = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(spacing: 12) {
            TextField("Add an item", text: $text)
                .submitLabel(.done)
                .focused($isFocused)
                .onSubmit(add)
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(Color(.tertiarySystemFill), in: .capsule)
            if text.isEmpty {
                // The system's own button, so iOS doesn't ask for permission to paste every time.
                PasteButton(payloadType: String.self) { strings in
                    let message = strings.joined(separator: "\n")
                    Task { @MainActor in onPaste(message) }
                }
                .buttonBorderShape(.capsule)
                .controlSize(.large)
                .tint(.buttonFill)
            } else {
                Button("Add", action: add)
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .controlSize(.large)
                    .tint(.buttonFill)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
    }

    private func add() {
        guard !text.isEmpty else { return }
        withAnimation { store.addTyped(text) }
        text = ""
        // Stay ready for the next one.
        isFocused = true
    }
}
