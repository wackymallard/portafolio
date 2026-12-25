import MaintenanceKit
import SwiftUI

/// The form for a new task or an existing one. Expects to be inside a `NavigationStack`.
struct TaskEditor: View {
    private let task: MaintenanceTask?
    private let onClose: () -> Void

    @Environment(TaskStore.self) private var store
    @State private var title: String
    @State private var category: TaskCategory
    @State private var due: Date
    @State private var repeats: Bool
    @State private var rule: RepeatRule
    @State private var leadDays: Int
    @State private var notes: String
    @FocusState private var titleIsFocused: Bool

    init(newTaskOn today: CalendarDay, onClose: @escaping () -> Void) {
        self.init(task: nil, today: today, onClose: onClose)
    }

    init(task: MaintenanceTask?, today: CalendarDay, onClose: @escaping () -> Void) {
        self.task = task
        self.onClose = onClose
        _title = State(initialValue: task?.title ?? "")
        _category = State(initialValue: task?.category ?? .other)
        _due = State(initialValue: (task?.due ?? today.adding(1, .week)).date())
        _repeats = State(initialValue: task == nil || task?.schedule.rule != nil)
        _rule = State(initialValue: task?.schedule.rule ?? RepeatRule(every: 3, .month))
        _leadDays = State(initialValue: task?.leadDays ?? 0)
        _notes = State(initialValue: task?.notes ?? "")
    }

    private var trimmedTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Form {
            Section {
                TextField("Name", text: $title)
                    .focused($titleIsFocused)
                Picker("Category", selection: $category) {
                    ForEach(TaskCategory.allCases, id: \.self) { Text($0.title) }
                }
            }
            Section {
                DatePicker("Due", selection: $due, displayedComponents: .date)
                Picker("Heads-up", selection: $leadDays) {
                    ForEach(LeadTime.options(including: leadDays), id: \.self) { Text(LeadTime.title(days: $0)) }
                }
            } footer: {
                Text("A heads-up is an extra reminder before the due date, useful for jobs you need to book.")
            }
            Section {
                Toggle("Repeats", isOn: $repeats.animation())
                if repeats {
                    Stepper(rule.summary, value: $rule.every, in: 1...99)
                    Picker("Unit", selection: $rule.unit) {
                        ForEach(RepeatRule.Unit.allCases, id: \.self) { Text($0.rawValue.capitalized + "s") }
                    }
                    .pickerStyle(.segmented)
                    Picker("Counts from", selection: $rule.basis) {
                        ForEach(RepeatRule.Basis.allCases, id: \.self) { Text($0.title) }
                    }
                }
            } footer: {
                if repeats { Text(rule.basis.explanation) }
            }
            Section("Notes") {
                TextField("Sizes, part numbers, how to do it", text: $notes, axis: .vertical)
                    .lineLimit(3...)
            }
        }
        .navigationTitle(task == nil ? "New Task" : "Edit Task")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if task != nil {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onClose)
                }
            }
            ToolbarItem(placement: .confirmationAction) {
                Button("Save", action: save).disabled(trimmedTitle.isEmpty)
            }
        }
        .onAppear {
            if task == nil { titleIsFocused = true }
        }
    }

    private func save() {
        let newDue = CalendarDay(due)
        let newRule = repeats ? rule : nil
        if let task {
            store.update {
                task.title = trimmedTitle
                task.category = category
                task.leadDays = leadDays
                task.notes = notes
                task.schedule.reschedule(due: newDue, rule: newRule)
            }
        } else {
            store.add([
                MaintenanceTask(
                    title: trimmedTitle, notes: notes, category: category,
                    schedule: TaskSchedule(due: newDue, rule: newRule), leadDays: leadDays)
            ])
        }
        onClose()
    }
}

enum LeadTime {
    /// Keeps the current value in the list even if it isn't one of the usual choices.
    static func options(including current: Int) -> [Int] {
        Set([0, 1, 3, 7, 14, 21, 30, current]).sorted()
    }

    static func title(days: Int) -> String {
        switch days {
        case 0: "None"
        case let days where days % 7 == 0: "\(DueText.count(days / 7, "week")) before"
        default: "\(DueText.count(days, "day")) before"
        }
    }
}

extension RepeatRule.Basis {
    var title: String {
        switch self {
        case .completion: "Day it's done"
        case .calendar: "Due date"
        }
    }

    var explanation: String {
        switch self {
        case .completion:
            "If you do it late, the next one moves later too. Best for filters and cleaning."
        case .calendar:
            "If you do it late, the next one stays on its usual date. Best for seasonal jobs."
        }
    }
}
