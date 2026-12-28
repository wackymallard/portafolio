import MessageUI
import SwiftUI

struct SendBar: View {
    let message: String
    @State private var isComposing = false
    @State private var copied: String?
    @State private var copies = 0

    /// False in the simulator, and on an iPhone without a number or iMessage.
    private let canText = MFMessageComposeViewController.canSendText()

    var body: some View {
        // Goes back to "Copy" when the message changes, because the copy is out of date then.
        let isCopied = copied == message
        HStack(spacing: 10) {
            Button {
                UIPasteboard.general.string = message
                copied = message
                copies += 1
            } label: {
                Label(isCopied ? "Copied" : "Copy", systemImage: isCopied ? "checkmark" : "doc.on.doc")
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
