import CartKit
import SwiftUI

/// Shows what was found in a message before any of it goes on the list.
struct ReviewView: View {
    let review: ListView.Review

    @Environment(ListStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var text: String
    @State private var sender: String
    @State private var requests: [GroceryRequest]
    /// Ticks changed by hand. The rest follow how sure the app is.
    @State private var choices: [String: Bool] = [:]

    init(review: ListView.Review) {
        self.review = review
        _text = State(initialValue: review.text)
        _sender = State(initialValue: review.sender ?? "")
        _requests = State(initialValue: MessageReader.read(review.text))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Message") {
                    TextField("Paste or type a message", text: $text, axis: .vertical)
                        .lineLimit(2...8)
                }
                // Copied chats already say who wrote what.
                if !requests.contains(where: { $0.requester != nil }) { senderSection }
                found("Found", requests.filter(\.isCertain))
                found("Not Sure About These", requests.filter { !$0.isCertain })
                if requests.isEmpty {
                    Section {
                        Label("No groceries found. You can change the message above.", systemImage: "questionmark.circle")
                            .foregroundStyle(.secondary)
                    }
                }
                if let waiting = review.waiting {
                    Section {
                        Button("Delete This Message", role: .destructive) {
                            store.discard(waiting)
                            dismiss()
                        }
                    }
                }
            }
            .onChange(of: text) { requests = MessageReader.read(text) }
            .safeAreaInset(edge: .bottom, spacing: 0) { addButton }
            .navigationTitle("From a Message")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private var senderSection: some View {
        Section {
            TextField("Who's it from? (optional)", text: $sender)
                .textContentType(.name)
            let names = store.recentSenders.filter { $0 != sender }
            if sender.isEmpty && !names.isEmpty {
                ScrollView(.horizontal) {
                    HStack {
                        ForEach(names, id: \.self) { name in
                            Button(name) { sender = name }
                                .buttonStyle(.bordered)
                                .buttonBorderShape(.capsule)
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
        }
    }

    @ViewBuilder private func found(_ title: String, _ requests: [GroceryRequest]) -> some View {
        if !requests.isEmpty {
            Section(title) {
                ForEach(requests, id: \.choiceID) { request in
                    RequestRow(request: request, aisle: store.aisle(for: request.name), effect: store.effect(of: request), isChosen: isChosen(request)) {
                        choices[request.choiceID] = !isChosen(request)
                    }
                }
            }
        }
    }

    private var addButton: some View {
        let count = requests.filter(isChosen).count
        return Button {
            store.add(requests.filter(isChosen), from: sender)
            if let waiting = review.waiting { store.discard(waiting) }
            dismiss()
        } label: {
            Text(count == 0 ? "Add Items" : count == 1 ? "Add 1 Item" : "Add \(count) Items")
                .fontWeight(.semibold)
                .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .tint(.buttonFill)
        .disabled(count == 0)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(.bar)
    }

    private func isChosen(_ request: GroceryRequest) -> Bool {
        choices[request.choiceID] ?? request.isCertain
    }
}

private struct RequestRow: View {
    let request: GroceryRequest
    let aisle: Aisle
    let effect: ListStore.Effect
    let isChosen: Bool
    let toggle: () -> Void

    var body: some View {
        Button(action: toggle) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Image(systemName: isChosen ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(isChosen ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                VStack(alignment: .leading, spacing: 2) {
                    title
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isChosen ? .isSelected : [])
    }

    private var title: Text {
        guard let quantity = request.quantity else { return Text(request.name) }
        return Text(request.name) + Text("  \(quantity.text)").foregroundStyle(.secondary)
    }

    private var detail: String {
        switch effect {
        case .adds: [aisle.title, request.requester.map { "For \($0)" }].compactMap(\.self).joined(separator: " · ")
        case .nothing: "Already on your list"
        case .raises(let quantity?): "Changes \(quantity.text) on your list to \(request.quantity?.text ?? "more")"
        case .raises(nil): "On your list without an amount"
        }
    }
}

extension GroceryRequest {
    /// Stays the same while the message around it is edited.
    fileprivate var choiceID: String { [key, quantity?.unit ?? "", requester ?? ""].joined(separator: "|") }
}
