import MessageUI
import SwiftUI

struct SendBar: View {
    let message: String
    @State private var isComposing = false
    @State private var copies = 0
    @State private var showsCopied = false

    /// False in the simulator, and on an iPhone without a number or iMessage.
    private let canText = MFMessageComposeViewController.canSendText()

    var body: some View {
        HStack(spacing: 10) {
            Button {
                UIPasteboard.general.string = message
                copies += 1
            } label: {
                Label(showsCopied ? "Copied" : "Copy", systemImage: showsCopied ? "checkmark" : "doc.on.doc")
                    .contentTransition(.symbolEffect(.replace))
            }
            .buttonStyle(SquareButtonStyle())
            .sensoryFeedback(.success, trigger: copies)

            if canText || LaunchOptions.showsTextButton {
                ShareLink(item: message) { Label("Share", systemImage: "square.and.arrow.up") }
                    .buttonStyle(SquareButtonStyle())
                Button("Send as Text") { isComposing = canText }
                    .buttonStyle(FilledButtonStyle())
            } else {
                ShareLink(item: message) { Text("Share Message") }
                    .buttonStyle(FilledButtonStyle())
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 10)
        .background(.bar)
        .task(id: copies) {
            guard copies > 0 else { return }
            showsCopied = true
            // Another tap cancels this wait and starts a new one.
            guard (try? await Task.sleep(for: .seconds(2))) != nil else { return }
            showsCopied = false
        }
        .sheet(isPresented: $isComposing) {
            MessageComposer(text: message) { isComposing = false }
                .ignoresSafeArea()
        }
    }
}

/// Apple's message screen. The user adds the recipient, can edit the text, and taps Send.
private struct MessageComposer: UIViewControllerRepresentable {
    let text: String
    let onFinish: () -> Void

    func makeUIViewController(context: Context) -> MFMessageComposeViewController {
        let composer = MFMessageComposeViewController()
        composer.body = text
        composer.messageComposeDelegate = context.coordinator
        return composer
    }

    func updateUIViewController(_ composer: MFMessageComposeViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onFinish: onFinish) }

    final class Coordinator: NSObject, MFMessageComposeViewControllerDelegate {
        private let onFinish: () -> Void

        init(onFinish: @escaping () -> Void) {
            self.onFinish = onFinish
        }

        func messageComposeViewController(
            _ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult
        ) {
            onFinish()
        }
    }
}
