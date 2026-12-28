import SwiftUI

/// Says what just happened to the list, and offers to undo it.
struct NoticeBanner: View {
    @Environment(ListStore.self) private var store
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        ZStack {
            if let notice = store.notice {
                banner(notice)
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    .task(id: notice.id) {
                        AccessibilityNotification.Announcement(notice.message).post()
                        try? await Task.sleep(for: .seconds(6))
                        if !Task.isCancelled, store.notice == notice { store.notice = nil }
                    }
            }
        }
        .animation(.default, value: store.notice)
    }

    private func banner(_ notice: ListStore.Notice) -> some View {
        HStack {
            Text(notice.message)
                .font(.subheadline)
                .padding(.vertical, 12)
            Spacer()
            if notice.canUndo {
                Button("Undo") { withAnimation { store.undo() } }
                    .fontWeight(.semibold)
                    .frame(minWidth: 44, minHeight: 44)
            }
        }
        .padding(.horizontal, 16)
        .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 16))
        .overlay { RoundedRectangle(cornerRadius: 16).strokeBorder(Color(.separator), lineWidth: 0.5) }
        .shadow(color: .black.opacity(0.12), radius: 8, y: 2)
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}
