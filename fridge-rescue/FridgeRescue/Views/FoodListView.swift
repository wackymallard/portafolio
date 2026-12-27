import SwiftData
import SwiftUI

struct FoodListView: View {
    let today: CalendarDay

    @Environment(\.modelContext) private var context
    @Environment(ReminderCenter.self) private var reminders
    @AppStorage(ReminderSettings.storageKey) private var settings = ReminderSettings()
    @Query(FoodItem.tracked) private var foods: [FoodItem]

    @State private var location: StorageLocation?
    @State private var search = ""
    @State private var editor: Editor?
    @State private var undoable: Undoable?
    @State private var pendingDelete: FoodItem?

    private enum Editor: Identifiable {
        case new
        case edit(FoodItem)

        var id: String {
            switch self {
            case .new: "new"
            case .edit(let item): item.id.uuidString
            }
        }
    }

    /// A copy of what the undo bar shows. The food itself may be deleted from the log while the bar is up,
    /// and reading a deleted SwiftData model crashes.
    private struct Undoable: Equatable {
        let id: UUID
        let name: String
        let outcome: Outcome
    }

    private var visibleFoods: [FoodItem] {
        foods.filter { food in
            (location == nil || food.location == location)
                && (search.isEmpty || food.name.localizedStandardContains(search))
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if foods.isEmpty {
                    emptyFridge
                } else {
                    foodList
                }
            }
            .navigationTitle("Fridge Rescue")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button("Add food", systemImage: "plus") { editor = .new }
                }
            }
            .safeAreaInset(edge: .bottom) { undoBar }
        }
        .sheet(item: $editor, onDismiss: deletePending) { editor in
            switch editor {
            case .new:
                FoodFormView(today: today)
            case .edit(let item):
                FoodFormView(
                    editing: item, today: today,
                    onResolve: { resolve(item, as: $0) },
                    onDelete: { pendingDelete = item }
                )
            }
        }
    }

    private var emptyFridge: some View {
        ContentUnavailableView {
            Label("Nothing to rescue yet", systemImage: "refrigerator")
        } description: {
            Text("Add food with its expiry date and you’ll get a reminder before it goes off.")
        } actions: {
            Button("Add your first food") { editor = .new }
                .buttonStyle(.borderedProminent)
                .tint(Color(.brandFill))
        }
    }

    private var foodList: some View {
        let groups = Dictionary(grouping: visibleFoods) { Urgency(daysLeft: today.days(until: $0.expiry)) }

        return List {
            Section {
                Picker("Show", selection: $location) {
                    Text("All").tag(StorageLocation?.none)
                    ForEach(StorageLocation.allCases) { location in
                        Text(location.name).tag(Optional(location))
                    }
                }
                .pickerStyle(.segmented)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            }

            if reminders.permission == .denied && settings.isOn {
                Section { NotificationsOffNotice() }
            }

            ForEach(Urgency.allCases) { urgency in
                if let foods = groups[urgency] {
                    Section(urgency.title) {
                        ForEach(foods) { row(for: $0) }
                    }
                }
            }
        }
        .animation(.default, value: visibleFoods)
        .searchable(text: $search, prompt: "Search food")
        .overlay {
            if groups.isEmpty {
                if search.isEmpty, let location {
                    ContentUnavailableView("Nothing in the \(location.name.lowercased())", systemImage: location.symbol)
                } else {
                    ContentUnavailableView.search(text: search)
                }
            }
        }
    }

    private func row(for item: FoodItem) -> some View {
        Button { editor = .edit(item) } label: {
            FoodRow(item: item, today: today)
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens details")
        .swipeActions(edge: .leading) { outcomeButton(.eaten, for: item) }
        .swipeActions(edge: .trailing) { outcomeButton(.tossed, for: item) }
        .contextMenu {
            outcomeButton(.eaten, for: item)
            outcomeButton(.tossed, for: item)
        }
    }

    private func outcomeButton(_ outcome: Outcome, for item: FoodItem) -> some View {
        Button(outcome.name, systemImage: outcome.symbol) { resolve(item, as: outcome) }
            .tint(outcome.buttonFill)
    }

    @ViewBuilder
    private var undoBar: some View {
        if let undoable {
            HStack {
                Text("\(undoable.name) \(undoable.outcome.name.lowercased())")
                    .lineLimit(1)
                Spacer()
                Button("Undo") { undo(undoable) }
                    .bold()
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 13)
            .background(.regularMaterial, in: .capsule)
            .shadow(color: .black.opacity(0.12), radius: 10, y: 3)
            .padding(.horizontal)
            .padding(.bottom, 8)
            .transition(.move(edge: .bottom).combined(with: .opacity))
            .task(id: undoable) {
                try? await Task.sleep(for: .seconds(5))
                if !Task.isCancelled { withAnimation { self.undoable = nil } }
            }
        }
    }

    private func resolve(_ item: FoodItem, as outcome: Outcome) {
        withAnimation {
            item.resolve(as: outcome)
            undoable = Undoable(id: item.id, name: item.name, outcome: outcome)
        }
        context.saveNow()
    }

    private func undo(_ undoable: Undoable) {
        let id = undoable.id
        let match = FetchDescriptor<FoodItem>(predicate: #Predicate { $0.id == id })
        withAnimation {
            try? context.fetch(match).first?.putBack()
            self.undoable = nil
        }
        context.saveNow()
    }

    /// Deletes once the form has gone, because the form still reads the food while it is closing.
    private func deletePending() {
        guard let item = pendingDelete else { return }
        pendingDelete = nil
        context.delete(item)
        context.saveNow()
    }
}

#if DEBUG
#Preview {
    FoodListView(today: CalendarDay(.now))
        .environment(ReminderCenter())
        .modelContainer(DemoData.container)
}
#endif
