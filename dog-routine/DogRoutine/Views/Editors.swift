import RoutineKit
import SwiftUI

struct DogEditor: View {
    @State var dog: Dog
    @Environment(RoutineStore.self) private var store

    var body: some View {
        NavigationStack {
            Form {
                Section("Name") {
                    TextField("Dog’s name", text: $dog.name)
                        .autocorrectionDisabled()
                }
                Section {
                    DailyGoalSteppers(mealsPerDay: $dog.mealsPerDay, walksPerDay: $dog.walksPerDay)
                } footer: {
                    Text("The app checks with you before logging more meals than this in one day.")
                }
            }
            .navigationTitle("Dog")
            .editorToolbar(canSave: !dog.name.trimmed.isEmpty) {
                dog.name = dog.name.trimmed
                store.update(dog)
            }
        }
        .editorSheet()
    }
}

/// Edits someone, or adds a new person when `member` is nil.
struct MemberEditor: View {
    let member: Member?

    @Environment(RoutineStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var colorIndex: Int?
    @State private var isConfirmingRemoval = false

    init(member: Member?) {
        self.member = member
        _name = State(initialValue: member?.name ?? "")
        _colorIndex = State(initialValue: member?.colorIndex)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name", text: $name)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier("memberName")
                }
                if member != nil {
                    Section("Color") { colors }
                }
                if let member, member.id != store.myMemberID {
                    Section {
                        Button("Remove \(member.name)", role: .destructive) { isConfirmingRemoval = true }
                            .confirmationDialog(
                                "Remove \(member.name)?", isPresented: $isConfirmingRemoval, titleVisibility: .visible
                            ) {
                                Button("Remove", role: .destructive) {
                                    store.remove(member)
                                    dismiss()
                                }
                            }
                    } footer: {
                        Text("Their past entries stay in the history.")
                    }
                }
            }
            .navigationTitle(member == nil ? "Add someone" : "Edit person")
            .editorToolbar(canSave: !name.trimmed.isEmpty, save: save)
        }
        .editorSheet()
    }

    private var colors: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 52))], spacing: 8) {
            ForEach(AvatarColor.all.indices, id: \.self) { index in
                Button { colorIndex = index } label: {
                    Circle()
                        .fill(AvatarColor.all[index].color)
                        .frame(width: 40, height: 40)
                        .overlay {
                            if index == colorIndex {
                                Image(systemName: "checkmark").foregroundStyle(.white).fontWeight(.bold)
                            }
                        }
                        .frame(width: 48, height: 48)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(AvatarColor.all[index].name)
                .accessibilityAddTraits(index == colorIndex ? .isSelected : [])
            }
        }
        .padding(.vertical, 4)
    }

    private func save() {
        guard var member else {
            store.addMember(named: name.trimmed)
            return
        }
        member.name = name.trimmed
        member.colorIndex = colorIndex ?? member.colorIndex
        store.update(member)
    }
}

extension View {
    /// Half height, and solid so the form stays easy to read over a busy screen.
    func editorSheet() -> some View {
        presentationDetents([.medium, .large])
            .presentationBackground(Color(uiColor: .systemGroupedBackground))
    }
}

private extension View {
    func editorToolbar(canSave: Bool, save: @escaping () -> Void) -> some View {
        modifier(EditorToolbar(canSave: canSave, save: save))
    }
}

private struct EditorToolbar: ViewModifier {
    let canSave: Bool
    let save: () -> Void
    @Environment(\.dismiss) private var dismiss

    func body(content: Content) -> some View {
        content
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        save()
                        dismiss()
                    }
                    .disabled(!canSave)
                }
            }
    }
}
