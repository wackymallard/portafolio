import RoutineKit
import SwiftUI

/// Adds an entry for someone else or an earlier time, or corrects an existing one.
struct EntryEditor: View {
    enum Subject: Identifiable {
        case new
        case existing(CareEvent)

        var id: UUID? {
            if case .existing(let event) = self { event.id } else { nil }
        }
    }

    let subject: Subject

    @Environment(RoutineStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var kind = CareKind.meal
    @State private var memberID: UUID?
    @State private var date = Date.now

    private var original: CareEvent? {
        if case .existing(let event) = subject { event } else { nil }
    }

    /// Everyone in the family, plus the person on this entry if they have since been removed.
    private var people: [Member] {
        store.routine.members.filter { !$0.isRemoved || $0.id == original?.memberID }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("What", selection: $kind) {
                        Text("Fed").tag(CareKind.meal)
                        Text("Walked").tag(CareKind.walk)
                    }
                    .pickerStyle(.segmented)
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                }

                Section {
                    Picker("Who", selection: $memberID) {
                        ForEach(people) { member in
                            Text(member.name).tag(Optional(member.id))
                        }
                    }
                    .accessibilityIdentifier("who")
                    DatePicker("When", selection: $date, in: ...Date.now)
                } footer: {
                    if let caution = store.routine.caution(logging: kind, at: date, ignoring: original?.id) {
                        Label(note(on: caution), systemImage: "exclamationmark.triangle.fill")
                            .foregroundStyle(.primary)
                            .padding(.top, 4)
                    }
                }

                if let original {
                    Button("Delete entry", role: .destructive) {
                        store.delete(original)
                        dismiss()
                    }
                }
            }
            .navigationTitle(original == nil ? "New entry" : "Edit entry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save)
                        .disabled(memberID == nil)
                }
            }
        }
        .presentationDetents([.medium, .large])
        .onAppear {
            kind = original?.kind ?? .meal
            memberID = original?.memberID ?? store.me?.id
            date = original?.date ?? .now
        }
    }

    private func note(on caution: Routine.Caution) -> String {
        switch caution {
        case .tooSoon(let other):
            "\(store.routine.name(of: other.memberID)) also \(kind.verb) \(store.routine.dogName) "
                + "at \(other.date.clockText)."
        case .fullyFed(let count, _):
            "\(store.routine.dogName) already has \(kind.counted(count)) logged that day."
        }
    }

    private func save() {
        guard let memberID else { return }
        if var event = original {
            event.kind = kind
            event.memberID = memberID
            event.date = date
            if event != original { store.update(event) }
        } else {
            store.log(kind, by: memberID, at: date)
        }
        dismiss()
    }
}
