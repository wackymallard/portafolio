import RoutineKit
import SwiftUI

extension View {
    /// Offers to take back the last entry for a few seconds.
    func undoBanner() -> some View {
        modifier(UndoBanner())
    }
}

private struct UndoBanner: ViewModifier {
    @Environment(RoutineStore.self) private var store
    @Environment(\.accessibilityVoiceOverEnabled) private var isVoiceOverOn

    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .bottom) {
                if let undo = store.undo {
                    HStack {
                        Text(message(for: undo))
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Button("Undo") { store.undoLastAction() }
                            .fontWeight(.semibold)
                            .frame(minHeight: 44)
                            .accessibilityIdentifier("undo")
                    }
                    .font(.subheadline)
                    .padding(.horizontal, 18)
                    .padding(.vertical, 4)
                    .background(.regularMaterial, in: .rect(cornerRadius: 18))
                    .shadow(color: .black.opacity(0.12), radius: 10, y: 3)
                    .padding(.horizontal)
                    .padding(.bottom, 8)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .task(id: undo) {
                        // VoiceOver needs time to reach the button, so then it stays until the next change.
                        guard !isVoiceOverOn, (try? await Task.sleep(for: .seconds(7))) != nil else { return }
                        store.dismissUndo()
                    }
                }
            }
            .animation(.snappy, value: store.undo)
    }

    private func message(for undo: RoutineStore.Undo) -> String {
        switch undo {
        case .logged(let event):
            "\(store.routine.name(of: event.memberID)) \(event.kind.verb) \(store.routine.dogName)"
        case .deleted:
            "Entry deleted"
        }
    }
}
