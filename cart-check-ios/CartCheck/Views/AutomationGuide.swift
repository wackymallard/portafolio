import SwiftUI

/// iOS doesn't let apps read messages, but a Shortcuts automation can pass them on.
/// Only the person can create one, so this explains how.
struct AutomationGuide: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    private var steps: [LocalizedStringKey] {
        let sender: LocalizedStringKey = "To see who asked for what, tap the arrow next to **Shortcut Input** and type the person's name under **From**."
        // iOS 27 moved automations into the shortcut editor.
        if #available(iOS 27, *) {
            return [
                "In the **Shortcuts** app, go to **Library**, then **Automation**, and tap the plus button. If you're asked to describe a shortcut, tap **Edit**.",
                "Tap **Automation** above the actions, then choose **Message**.",
                "Tap the empty **Sender** and pick someone who texts you what to buy.",
                "Search for **Add Groceries from a Message** and tap it.",
                "Tap **Message** in the action, then **Select Variable**, and choose **Shortcut Input**. Leave the **Receive** box this adds as it is.",
                sender,
            ]
        }
        return [
            "In the **Shortcuts** app, go to **Automation** and add a new one.",
            "Choose **Message**. Under **Sender**, pick someone who texts you what to buy.",
            "Select **Run Immediately**, then tap **Next**.",
            "Tap **Create New Shortcut** or **New Blank Automation**. Search for **Add Groceries from a Message** and tap it.",
            "Tap **Message** in the action, then **Select Variable**, and choose **Shortcut Input**.",
            sender,
            "Tap **Done** or the checkmark.",
        ]
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text(
                        "iPhone doesn't let apps read your messages. The Shortcuts app can pass them to Cart Check as they arrive, from the people you choose."
                    )
                }
                Section("Set It Up Once per Person") {
                    ForEach(steps.indices, id: \.self) { index in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text("\(index + 1)")
                                .font(.headline)
                                .foregroundStyle(.tint)
                                .frame(minWidth: 16)
                            Text(steps[index])
                        }
                        .accessibilityElement(children: .combine)
                    }
                    Button("Open Shortcuts") { openURL(URL(string: "shortcuts://")!) }
                }
                Section("What Happens Then") {
                    Label("Groceries go straight on your list.", systemImage: "checkmark.circle")
                    Label("If something might not be a grocery, the message waits at the top of your list.", systemImage: "questionmark.circle")
                    Label("All other messages are ignored. Nothing leaves your iPhone.", systemImage: "lock")
                }
                Section("With Siri") {
                    Text("Say “Add to Cart Check”, then say what you need.")
                }
            }
            .navigationTitle("Automatic Messages")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
