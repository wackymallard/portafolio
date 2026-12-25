import RoutineKit
import SwiftUI

struct HistoryView: View {
    @Environment(RoutineStore.self) private var store
    @State private var entry: EntryEditor.Subject?

    var body: some View {
        NavigationStack {
            List {
                ForEach(store.routine.days()) { day in
                    Section {
                        ForEach(day.events) { event in
                            Button { entry = .existing(event) } label: { EventRow(event: event) }
                                .buttonStyle(.plain)
                                .swipeActions {
                                    Button("Delete", role: .destructive) { store.delete(event) }
                                }
                        }
                    } header: {
                        HStack {
                            Text(day.start.dayText)
                            Spacer()
                            Text(summary(of: day))
                                .fontWeight(.regular)
                        }
                        .textCase(nil)
                    }
                }
            }
            .overlay {
                if store.routine.events.isEmpty {
                    ContentUnavailableView(
                        "Nothing logged yet", systemImage: "pawprint",
                        description: Text("Every meal and walk for \(store.routine.dogName) will be listed here."))
                }
            }
            .navigationTitle("History")
            .toolbar {
                Button("Add entry", systemImage: "plus") { entry = .new }
            }
            .undoBanner()
        }
        .sheet(item: $entry) { EntryEditor(subject: $0) }
    }

    private func summary(of day: Routine.Day) -> String {
        CareKind.allCases
            .filter { day.count(of: $0) > 0 }
            .map { $0.counted(day.count(of: $0)) }
            .joined(separator: ", ")
    }
}
