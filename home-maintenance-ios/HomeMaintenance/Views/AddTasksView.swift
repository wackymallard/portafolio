import MaintenanceKit
import SwiftData
import SwiftUI

/// Pick several common jobs at once, or write your own.
struct AddTasksView: View {
    @Environment(TaskStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @AppStorage(AppSettings.southernHemisphereKey) private var southernHemisphere = false
    @Query private var existing: [MaintenanceTask]
    @State private var selection: Set<String> = []

    var body: some View {
        let added = Set(existing.filter { $0.due != nil }.compactMap(\.templateID))
        NavigationStack {
            List {
                NavigationLink {
                    TaskEditor(newTaskOn: store.today) { dismiss() }
                } label: {
                    Label("Create Your Own", systemImage: "square.and.pencil")
                }
                ForEach(TaskCategory.allCases, id: \.self) { category in
                    let templates = TaskTemplate.all.filter { $0.category == category }
                    if !templates.isEmpty {
                        Section(category.title) {
                            ForEach(templates) { row(for: $0, isAdded: added.contains($0.id)) }
                        }
                    }
                }
            }
            .navigationTitle("Add Tasks")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(selection.isEmpty ? "Add" : "Add \(selection.count)", action: addSelected)
                        .disabled(selection.isEmpty)
                }
            }
        }
    }

    private func row(for template: TaskTemplate, isAdded: Bool) -> some View {
        let isSelected = selection.contains(template.id)
        let firstDue = firstDue(of: template).formatted(relativeTo: store.today)
        return Button {
            selection.formSymmetricDifference([template.id])
        } label: {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(template.title)
                        .foregroundStyle(isAdded ? .secondary : .primary)
                    Text(isAdded ? "Already added" : "\(template.rule.summary), first due \(firstDue)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if !isAdded {
                    Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(isSelected ? AnyShapeStyle(.tint) : AnyShapeStyle(.tertiary))
                        .accessibilityHidden(true)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .disabled(isAdded)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func firstDue(of template: TaskTemplate) -> CalendarDay {
        template.firstDue(from: store.today, southernHemisphere: southernHemisphere)
    }

    private func addSelected() {
        store.add(
            TaskTemplate.all
                .filter { selection.contains($0.id) }
                .map { MaintenanceTask(template: $0, due: firstDue(of: $0)) })
        dismiss()
    }
}
