import SlotKit
import SwiftUI

struct WordingView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        Form {
            Section("Before the times") {
                TextField("Greeting", text: $model.preferences.greeting, axis: .vertical)
            }
            Section {
                TextField("Closing", text: $model.preferences.closing, axis: .vertical)
            } header: {
                Text("After the times")
            } footer: {
                Text("This wording is used for every message. You can still change a single message before you send it.")
            }
            if let message = model.message {
                Section("Preview") {
                    MessageBubble(text: message)
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.clear)
                }
            }
            if model.preferences.greeting != standard.greeting || model.preferences.closing != standard.closing {
                Button("Use the Original Wording") {
                    model.preferences.greeting = standard.greeting
                    model.preferences.closing = standard.closing
                }
            }
        }
        .navigationTitle("Wording")
        .navigationBarTitleDisplayMode(.inline)
    }

    private let standard = Preferences()
}
