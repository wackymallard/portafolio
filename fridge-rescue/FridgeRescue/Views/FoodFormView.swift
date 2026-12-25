import SwiftData
import SwiftUI

/// Adds a food, or edits one that is already tracked.
struct FoodFormView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var context
    @Environment(ReminderCenter.self) private var reminders
    @AppStorage(ReminderSettings.storageKey) private var settings = ReminderSettings()

    private let item: FoodItem?
    private let today: CalendarDay
    private let onResolve: (Outcome) -> Void
    private let onDelete: () -> Void

    @State private var draft: FoodDraft
    @State private var isConfirmingDelete = false
    @State private var addedCount = 0
    @FocusState private var isNameFocused: Bool

    init(
        editing item: FoodItem? = nil,
        today: CalendarDay,
        onResolve: @escaping (Outcome) -> Void = { _ in },
        onDelete: @escaping () -> Void = {}
    ) {
        self.item = item
        self.today = today
        self.onResolve = onResolve
        self.onDelete = onDelete
        _draft = State(initialValue: item.map(FoodDraft.init) ?? FoodDraft(expiry: today.adding(days: 7)))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name, such as milk", text: $draft.name)
                        .focused($isNameFocused)
                        .submitLabel(.done)
                    TextField("Quantity (optional)", text: $draft.quantity)
                        .submitLabel(.done)
                    categoryPicker
                }

                Section("Expiry date") {
                    DatePicker("Expires", selection: expiryDate, displayedComponents: .date)
                    quickDates
                }

                Section("Kept in") {
                    Picker("Kept in", selection: $draft.location) {
                        ForEach(StorageLocation.allCases) { Text($0.name).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }

                Section {
                    Toggle("Remind me", isOn: $draft.remindersOn)
                } footer: {
                    Text(reminderNote)
                }

                if let item {
                    existingFoodActions(for: item)
                } else {
                    Section {
                        Button("Save and add another", action: saveAndAddAnother)
                            .disabled(draft.trimmedName.isEmpty)
                    } footer: {
                        if addedCount > 0 {
                            Text("Added \(addedCount) so far.")
                        }
                    }
                }
            }
            .navigationTitle(item == nil ? "Add food" : "Edit food")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(addedCount > 0 ? "Done" : "Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        save()
                        dismiss()
                    }
                    .disabled(draft.trimmedName.isEmpty)
                }
            }
            .onAppear { isNameFocused = item == nil }
        }
    }

    private var categoryPicker: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(FoodCategory.allCases) { category in
                    let isSelected = draft.category == category
                    Button { draft.category = category } label: {
                        VStack(spacing: 2) {
                            Text(category.emoji).font(.title2)
                            Text(category.name).font(.caption2)
                        }
                        .frame(minWidth: 58)
                        .padding(.vertical, 7)
                        .padding(.horizontal, 4)
                        .background(
                            isSelected ? Color.accentColor.opacity(0.16) : Color(.tertiarySystemFill),
                            in: .rect(cornerRadius: 11)
                        )
                        .overlay {
                            RoundedRectangle(cornerRadius: 11)
                                .strokeBorder(Color.accentColor, lineWidth: isSelected ? 1.5 : 0)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(category.name)
                    .accessibilityAddTraits(isSelected ? .isSelected : [])
                }
            }
            .padding(.vertical, 2)
        }
        .scrollIndicators(.hidden)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Category")
    }

    private var quickDates: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                quickDate("3 days", days: 3)
                quickDate("1 week", days: 7)
                quickDate("2 weeks", days: 14)
                quickDate("1 month", days: 30)
                quickDate("3 months", days: 90)
            }
        }
        .scrollIndicators(.hidden)
    }

    private func quickDate(_ title: String, days: Int) -> some View {
        let day = today.adding(days: days)
        let isSelected = draft.expiry == day
        return Button { draft.expiry = day } label: {
            Text(title).foregroundStyle(isSelected ? Color.accentColor : .primary)
        }
        .buttonStyle(.bordered)
        .tint(isSelected ? .accentColor : .secondary)
        .accessibilityLabel("Expires in \(title)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func existingFoodActions(for item: FoodItem) -> some View {
        Section {
            Button("Mark as eaten", systemImage: Outcome.eaten.symbol) { finish(as: .eaten) }
            Button("Mark as tossed", systemImage: Outcome.tossed.symbol) { finish(as: .tossed) }
            Button("Delete", systemImage: "xmark", role: .destructive) { isConfirmingDelete = true }
                .confirmationDialog(
                    "Delete \(item.name)?", isPresented: $isConfirmingDelete, titleVisibility: .visible
                ) {
                    Button("Delete food", role: .destructive) {
                        onDelete()
                        dismiss()
                    }
                } message: {
                    Text("It won’t appear in your log.")
                }
        }
    }

    private var expiryDate: Binding<Date> {
        Binding {
            draft.expiry.date(hour: 12)
        } set: {
            draft.expiry = CalendarDay($0)
        }
    }

    private var reminderNote: String {
        guard draft.remindersOn else { return "You won’t be reminded about this food." }
        guard settings.isOn else { return "Reminders are turned off in Settings." }
        if reminders.permission == .denied { return "Notifications for Fridge Rescue are off in iOS Settings." }

        let isUnchanged = item.map { $0.remindersOn && $0.expiry == draft.expiry } ?? false
        let candidate = ReminderCandidate(
            name: draft.name, expiry: draft.expiry,
            trackedSince: isUnchanged ? item?.trackedSince ?? .now : .now
        )
        guard let first = ReminderPlanner.plan([candidate], settings: settings, now: .now).first else {
            return "There’s no reminder time left before this date."
        }
        let time = first.day.date(hour: first.hour, minute: first.minute)
        return "Next reminder: \(first.day.label) at \(time.formatted(date: .omitted, time: .shortened))."
    }

    private func save() {
        if let item {
            item.apply(draft)
        } else {
            context.insert(FoodItem(draft))
        }
        context.saveNow()

        if draft.remindersOn && settings.isOn {
            Task { await reminders.requestPermissionIfNeeded() }
        }
    }

    private func saveAndAddAnother() {
        save()
        addedCount += 1
        // Shopping often shares a place and a date, so keep those for the next food.
        draft.name = ""
        draft.quantity = ""
        isNameFocused = true
    }

    private func finish(as outcome: Outcome) {
        dismiss()
        onResolve(outcome)
    }
}

#if DEBUG
#Preview {
    FoodFormView(today: CalendarDay(.now))
        .environment(ReminderCenter())
        .modelContainer(DemoData.container)
}
#endif
