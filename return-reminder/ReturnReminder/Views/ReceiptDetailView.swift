import ReturnReminderCore
import SwiftData
import SwiftUI

struct ReceiptDetailView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @Environment(ReminderCenter.self) private var reminders
    @Environment(AppSettings.self) private var settings

    let receipt: Receipt
    let today: CalendarDay

    @State private var editor: EditorRequest?
    @State private var confirmsDelete = false

    private var daysLeft: Int { today.days(until: receipt.deadline) }

    var body: some View {
        // The screen is still sliding away when its receipt is deleted, and reading a deleted receipt crashes.
        if receipt.isDeleted || receipt.modelContext == nil {
            Color.clear
        } else {
            content
        }
    }

    private var content: some View {
        List {
            Section { header } footer: {
                Text(DeadlineText.explanation(source: receipt.source, windowDays: receipt.windowDays,
                                              store: StorePolicy.match(receipt.merchant)))
            }
            Section {
                LabeledContent("Bought", value: receipt.purchaseDay.shortText)
                if let total = receipt.formattedTotal { LabeledContent("Total", value: total) }
                if !receipt.note.isEmpty { LabeledContent("Items", value: receipt.note) }
            }
            if !receipt.pages.isEmpty {
                Section("Receipt") { PageStrip(pages: receipt.sortedPages.map(\.imageData)) }
            }
            Section {
                if receipt.status == .active {
                    Button("Mark as Returned", systemImage: "checkmark.circle") { setStatus(.returned) }
                    Button("Keep It", systemImage: "bag") { setStatus(.kept) }
                } else {
                    Button("Move Back to Returns", systemImage: "arrow.uturn.backward") { setStatus(.active) }
                }
                Button("Delete", systemImage: "trash", role: .destructive) { confirmsDelete = true }
                    .foregroundStyle(.red)
                    .confirmationDialog("Delete this receipt?", isPresented: $confirmsDelete, titleVisibility: .visible) {
                        Button("Delete Receipt", role: .destructive, action: delete)
                    } message: {
                        Text("The scan and its reminders will be removed.")
                    }
            } footer: {
                if receipt.status == .active { Text("Returning it or keeping it stops the reminders.") }
            }
        }
        .navigationTitle(receipt.merchant)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button("Edit") {
                editor = EditorRequest(draft: receipt.draft(standardWindow: settings.standardWindow),
                                       pages: receipt.sortedPages.map(\.imageData), receipt: receipt)
            }
        }
        .sheet(item: $editor) { ReceiptEditorView(request: $0, today: today) }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(headline)
                .font(.system(.largeTitle, design: .rounded, weight: .bold))
                .foregroundStyle(receipt.status == .active ? Urgency(daysLeft: daysLeft).color : .secondary)
            Text(daysLeft < 0 ? "Return window ended \(receipt.deadline.shortText)" : "Return by \(receipt.deadline.shortText)")
                .font(.title3)
        }
        .padding(.vertical, 8)
        .accessibilityElement(children: .combine)
    }

    private var headline: String {
        switch receipt.status {
        case .returned: "Returned"
        case .kept: "Kept"
        case .active:
            switch daysLeft {
            case ..<0: "Window ended"
            case 0: "Last day"
            case 1: "1 day left"
            default: "\(daysLeft) days left"
            }
        }
    }

    private func setStatus(_ status: ReceiptStatus) {
        withAnimation { receipt.status = status }
        try? context.save()
        reminders.sync()
    }

    private func delete() {
        dismiss()
        context.delete(receipt)
        try? context.save()
        reminders.sync()
    }
}
