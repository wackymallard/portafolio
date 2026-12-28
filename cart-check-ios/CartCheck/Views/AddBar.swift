import SwiftUI

/// Where everything enters the list: type an item, or paste a message.
struct AddBar: View {
    let onPaste: (String) -> Void

    @Environment(ListStore.self) private var store
    @Environment(\.dynamicTypeSize) private var textSize
    @State private var text = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        HStack(spacing: 12) {
            TextField("Add an item", text: $text, prompt: Text("Add an item").foregroundStyle(Color(.secondaryLabel)))
                .submitLabel(.done)
                .focused($isFocused)
                .onSubmit(add)
                .padding(.horizontal, 14)
                .frame(minHeight: 44)
                .background(Color(.tertiarySystemFill), in: .capsule)
            if text.isEmpty {
                if textSize.isAccessibilitySize {
                    // Leaves room to type.
                    pasteButton.labelStyle(.iconOnly)
                } else {
                    pasteButton
                }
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

    /// The system's own button, so iOS doesn't ask for permission to paste every time.
    private var pasteButton: some View {
        PasteButton(payloadType: String.self) { strings in
            let message = strings.joined(separator: "\n")
            Task { @MainActor in onPaste(message) }
        }
        .buttonBorderShape(.capsule)
        .controlSize(.large)
        .tint(.buttonFill)
    }

    private func add() {
        guard !text.isEmpty else { return }
        withAnimation { store.addTyped(text) }
        text = ""
        // Stay ready for the next one.
        isFocused = true
    }
}
