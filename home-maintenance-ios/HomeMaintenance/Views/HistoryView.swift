import MaintenanceKit
import SwiftData
import SwiftUI

struct HistoryView: View {
    @Query private var records: [CompletionRecord]

    private var months: [(title: String, records: [CompletionRecord])] {
        Dictionary(grouping: records) { $0.day.key / 100 }
            .sorted { $0.key > $1.key }
            .map { _, records in
                let sorted = records.sorted(by: CompletionRecord.newestFirst)
                return (sorted[0].day.monthAndYear, sorted)
            }
    }

    var body: some View {
        NavigationStack {
            List {
                ForEach(months, id: \.title) { month in
                    Section(month.title) {
                        ForEach(month.records) { record in
                            if let task = record.task {
                                NavigationLink(value: task) { CompletionRow(record: record, showsTitle: true) }
                            }
                        }
                    }
                }
            }
            .overlay {
                if records.isEmpty {
                    ContentUnavailableView(
                        "No history yet", systemImage: "clock.arrow.circlepath",
                        description: Text("Tasks you mark done are listed here, with the date and any notes."))
                }
            }
            .navigationTitle("History")
            .navigationDestination(for: MaintenanceTask.self) { TaskDetailView(task: $0) }
        }
    }
}

struct CompletionRow: View {
    let record: CompletionRecord
    let showsTitle: Bool

    @Environment(TaskStore.self) private var store

    private var isLast: Bool { record.task?.lastRecorded?.id == record.id }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            if showsTitle, let task = record.task {
                Text(task.title)
            }
            Text(record.day.date().formatted(date: .abbreviated, time: .omitted))
                .font(showsTitle ? .subheadline : .body)
                .foregroundStyle(showsTitle ? .secondary : .primary)
            if !record.note.isEmpty {
                Text(record.note)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .swipeActions(edge: .trailing) {
            // Undoing the last one also moves the due date back.
            Button(isLast ? "Undo" : "Delete", role: .destructive) {
                store.remove(record)
            }
        }
    }
}
