import SwiftUI

/// The frame every editor shares: a form with Cancel and Save.
struct EditorSheet<Content: View>: View {
    let title: String
    /// The labels of the main length fields, in the order people fill them in.
    let lengths: [String]
    let canSave: Bool
    let save: () -> Void
    @ViewBuilder let content: Content

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form { content }
                .lengthKeyboard(order: lengths)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { dismiss() }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") {
                            save()
                            dismiss()
                        }
                        .disabled(!canSave)
                    }
                }
        }
    }
}

extension String {
    /// The text without stray spaces, or `fallback` when there's nothing left.
    func orIfBlank(_ fallback: String) -> String {
        let trimmed = trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? fallback : trimmed
    }
}
