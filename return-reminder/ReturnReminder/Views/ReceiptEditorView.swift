import ReturnReminderCore
import SwiftData
import SwiftUI

/// What to show in the editor: a new receipt, or an existing one to change.
struct EditorRequest: Identifiable {
    let id = UUID()
    let draft: ReceiptDraft
    let pages: [Data]
    let receipt: Receipt?
}

struct ReceiptEditorView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @Environment(ReminderCenter.self) private var reminders
    @Environment(AppSettings.self) private var settings

    private let request: EditorRequest
    private let today: CalendarDay
    @State private var draft: ReceiptDraft
    @State private var totalText: String

    init(request: EditorRequest, today: CalendarDay) {
        self.request = request
        self.today = today
        _draft = State(initialValue: request.draft)
        _totalText = State(initialValue: request.draft.total?.formatted(.number.precision(.fractionLength(2)).grouping(.never)) ?? "")
    }

    var body: some View {
        NavigationStack {
            Form {
                if !draft.alerts.isEmpty { alerts }
                details
                deadline
                upcomingReminders
                if !request.pages.isEmpty {
                    Section("Receipt") { PageStrip(pages: request.pages) }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(request.receipt == nil ? "New Return" : "Edit Return")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(merchantName.isEmpty)
                }
            }
        }
        // A stray swipe shouldn't throw away edits or a fresh scan; Cancel still does.
        .interactiveDismissDisabled(draft != request.draft || (request.receipt == nil && !request.pages.isEmpty))
    }

    private var alerts: some View {
        Section {
            ForEach(draft.alerts, id: \.self) { alert in
                Label {
                    Text(text(for: alert))
                } icon: {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                }
            }
        }
    }

    private var details: some View {
        Section {
            LabeledContent("Store") {
                TextField("Store name", text: Binding(get: { draft.merchant }, set: { draft.setMerchant($0) }))
                    .textInputAutocapitalization(.words)
                    .multilineTextAlignment(.trailing)
                    .accessibilityIdentifier("storeField")
            }
            LabeledContent("Total") {
                HStack(spacing: 4) {
                    TextField("Optional", text: $totalText)
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.trailing)
                        .onChange(of: totalText) { draft.total = MoneyInput.parse(totalText) }
                    Text(draft.currencyCode ?? Receipt.localCurrency).foregroundStyle(.secondary)
                }
            }
            LabeledContent("Items") {
                TextField("Optional", text: $draft.note).multilineTextAlignment(.trailing)
            }
        }
    }

    private var deadline: some View {
        Section {
            DatePicker("Bought", selection: day(\.purchaseDay) { $0.setPurchaseDay($1) },
                       in: ...today.date(hour: 23, minute: 59), displayedComponents: .date)
            DatePicker("Return by", selection: day(\.deadline) { $0.setDeadline($1) },
                       in: draft.purchaseDay.date()..., displayedComponents: .date)
        } footer: {
            Text(DeadlineText.explanation(source: draft.source, windowDays: draft.windowDays, store: draft.store))
                .accessibilityIdentifier("deadlineExplanation")
        }
    }

    private var upcomingReminders: some View {
        Section("Reminders") {
            let plan = ReminderPlanner.plan(deadlines: [request.id: draft.deadline], preferences: settings.reminders, now: .now)
            if draft.deadline < today {
                Text("The return window has already ended, so there’s nothing to remind you about.")
            } else if plan.isEmpty {
                Text("This deadline is too close for your reminder settings. You won’t get a reminder.")
            } else {
                ForEach(plan, id: \.identifier) { reminder in
                    Label("\(reminder.day.shortText) at \(reminder.fireDate.formatted(date: .omitted, time: .shortened))", systemImage: "bell")
                }
            }
        }
    }

    private func day(_ value: KeyPath<ReceiptDraft, CalendarDay>, set: @escaping (inout ReceiptDraft, CalendarDay) -> Void) -> Binding<Date> {
        Binding(get: { draft[keyPath: value].noon }, set: { set(&draft, CalendarDay($0)) })
    }

    private func text(for alert: ReceiptDraft.Alert) -> String {
        switch alert {
        case .purchaseDateNotFound:
            "No purchase date was found, so today is filled in. Check it below."
        case .purchaseDateAmbiguous:
            "The purchase date could be read as day/month or month/day. Check it below."
        case .severalWindows(let days):
            "This receipt lists more than one return window (\(days.map(String.init).formatted(.list(type: .and))) days). The shortest is filled in."
        case .allSalesFinal:
            "This receipt says all sales are final. The store may not accept a return."
        }
    }

    private var merchantName: String { draft.merchant.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func save() {
        draft.note = draft.note.trimmingCharacters(in: .whitespacesAndNewlines)
        if let receipt = request.receipt {
            receipt.apply(draft)
            receipt.merchant = merchantName
            reminders.cancelSnooze(for: receipt.id)
        } else {
            let receipt = Receipt(draft: draft, pages: request.pages)
            receipt.merchant = merchantName
            context.insert(receipt)
        }
        try? context.save()
        dismiss()
        // The first save is when a reminder first means something, so that's when to ask.
        Task { await reminders.requestAuthorization() }
    }
}
