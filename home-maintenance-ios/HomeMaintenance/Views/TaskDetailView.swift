import MaintenanceKit
import SwiftUI

struct TaskDetailView: View {
    let task: MaintenanceTask

    @Environment(TaskStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var isEditing = false
    @State private var isLogging = false
    @State private var isConfirmingDelete = false
    @State private var deletesOnDisappear = false

    var body: some View {
        // The same task can be open on both tabs and deleted from one of them.
        if task.modelContext == nil {
            ContentUnavailableView("This task was deleted", systemImage: "trash")
        } else {
            details
        }
    }

    private var details: some View {
        List {
            status
            if !task.notes.isEmpty {
                Section("Notes") { Text(task.notes) }
            }
            if task.due != nil {
                Section("Schedule") {
                    LabeledContent("Repeats", value: task.schedule.rule?.summary ?? "Never")
                    if let rule = task.schedule.rule {
                        LabeledContent("Counts from", value: rule.basis.title)
                    }
                    LabeledContent("Heads-up", value: LeadTime.title(days: task.leadDays))
                }
            }
            if !task.completions.isEmpty {
                Section("History") {
                    ForEach(task.completions.sorted(by: CompletionRecord.newestFirst)) { record in
                        CompletionRow(record: record, showsTitle: false)
                    }
                }
            }
            Section {
                Button("Delete Task", role: .destructive) { isConfirmingDelete = true }
                    .confirmationDialog(
                        "Delete \(task.title)?", isPresented: $isConfirmingDelete, titleVisibility: .visible
                    ) {
                        Button("Delete Task and History", role: .destructive) {
                            // Deleting while this screen is still visible would crash it.
                            deletesOnDisappear = true
                            dismiss()
                        }
                    } message: {
                        Text("This can't be undone.")
                    }
            }
        }
        .onDisappear {
            if deletesOnDisappear { store.delete(task) }
        }
        .undoBanner()
        .navigationTitle(task.title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Button(task.due == nil ? "Schedule Again" : "Edit") { isEditing = true }
        }
        .sheet(isPresented: $isEditing) {
            NavigationStack { TaskEditor(task: task, today: store.today) { isEditing = false } }
        }
        .sheet(isPresented: $isLogging) { LogCompletionView(task: task) }
    }

    private var status: some View {
        Section {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Image(systemName: task.category.symbol).accessibilityHidden(true)
                    Text(task.category.title)
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
                Text(task.dueSummary(today: store.today))
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(
                        task.schedule.needsAttention(on: store.today)
                            ? task.dueColor(today: store.today) : .primary)
                if let due = task.due {
                    Text(due.date().formatted(date: .complete, time: .omitted))
                        .foregroundStyle(.secondary)
                }
            }
            .padding(.vertical, 4)

            if task.due != nil {
                Button {
                    withAnimation { store.complete(task) }
                } label: {
                    Text("Mark Done").frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .tint(.buttonFill)
                .controlSize(.large)
                .listRowSeparator(.hidden)

                Button("Add a Note or Change the Date…") { isLogging = true }

                if task.schedule.needsAttention(on: store.today) {
                    Menu("Snooze") {
                        Button("Until Tomorrow") { store.snooze(task, days: 1) }
                        Button("For 3 Days") { store.snooze(task, days: 3) }
                        Button("For a Week") { store.snooze(task, days: 7) }
                    }
                }
            }
        }
    }
}

/// Records a completion with a note, or one that happened on an earlier day.
private struct LogCompletionView: View {
    let task: MaintenanceTask

    @Environment(TaskStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var date = Date()
    @State private var note = ""

    var body: some View {
        NavigationStack {
            Form {
                DatePicker("Done on", selection: $date, in: ...Date(), displayedComponents: .date)
                Section {
                    TextField("Note", text: $note, axis: .vertical)
                        .lineLimit(3...)
                } footer: {
                    Text("For example, the part you used, what it cost, or who did the work.")
                }
            }
            .navigationTitle("Mark Done")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        store.complete(
                            task, on: CalendarDay(date),
                            note: note.trimmingCharacters(in: .whitespacesAndNewlines))
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
