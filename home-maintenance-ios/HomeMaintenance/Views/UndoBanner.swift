import SwiftUI

extension View {
    /// Confirms a completed task at the bottom of the screen and offers to undo it.
    func undoBanner() -> some View { modifier(UndoBanner()) }
}

private struct UndoBanner: ViewModifier {
    @Environment(TaskStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .bottom) {
                if let undoable = store.undoable {
                    banner(undoable)
                        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                        .task(id: undoable.recordID) {
                            // Long enough to read. After this, undo is still in History.
                            try? await Task.sleep(for: .seconds(8))
                            if !Task.isCancelled, store.undoable == undoable { store.undoable = nil }
                        }
                }
            }
            .animation(.default, value: store.undoable)
            .sensoryFeedback(.success, trigger: store.undoable) { _, new in new != nil }
    }

    private func banner(_ undoable: TaskStore.UndoableCompletion) -> some View {
        HStack {
            Image(systemName: "checkmark.circle.fill")
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            Text(undoable.message)
                .font(.subheadline)
            Spacer()
            Button("Undo") { withAnimation { store.undoLastCompletion() } }
                .fontWeight(.semibold)
                .frame(minWidth: 44, minHeight: 44)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16))
        .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color(.separator), lineWidth: 0.5) }
        .shadow(color: .black.opacity(0.12), radius: 8, y: 2)
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}
