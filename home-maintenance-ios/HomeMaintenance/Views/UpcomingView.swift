import MaintenanceKit
import SwiftData
import SwiftUI

struct UpcomingView: View {
    @Binding var path: [MaintenanceTask]

    @Environment(TaskStore.self) private var store
    @Query private var allTasks: [MaintenanceTask]
    @State private var isAdding = false

    private var groups: [(group: DueGroup, tasks: [MaintenanceTask])] {
        let scheduled = allTasks.filter { $0.due != nil }
            .sorted { ($0.due!, $0.title) < ($1.due!, $1.title) }
        let grouped = Dictionary(grouping: scheduled) { DueGroup(due: $0.due!, today: store.today) }
        return DueGroup.allCases.compactMap { group in grouped[group].map { (group, $0) } }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if !groups.isEmpty {
                    PermissionNotice()
                }
                ForEach(groups, id: \.group) { group, tasks in
                    Section(group.title) {
                        ForEach(tasks) { TaskRow(task: $0) }
                    }
                }
            }
            .overlay {
                if groups.isEmpty { emptyState }
            }
            .undoBanner()
            .navigationTitle("Upcoming")
            .navigationDestination(for: MaintenanceTask.self) { TaskDetailView(task: $0) }
            .toolbar {
                Button("Add Task", systemImage: "plus") { isAdding = true }
            }
            .sheet(isPresented: $isAdding) { AddTasksView() }
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("Nothing scheduled", systemImage: "house")
        } description: {
            Text("Pick the jobs your home needs and get a reminder when each one is due.")
        } actions: {
            // ButtonFill is darker than the accent color, so white text stays readable in dark mode.
            Button("Choose Tasks") { isAdding = true }
                .buttonStyle(.borderedProminent)
                .tint(.buttonFill)
        }
    }
}

private struct TaskRow: View {
    let task: MaintenanceTask

    @Environment(TaskStore.self) private var store
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        NavigationLink(value: task) {
            HStack(spacing: 12) {
                Button {
                    withAnimation { store.complete(task) }
                } label: {
                    Image(systemName: "circle")
                        .font(.title2)
                        .foregroundStyle(task.dueColor(today: store.today))
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(.rect)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel("Mark \(task.title) done")

                VStack(alignment: .leading, spacing: 2) {
                    Text(task.title)
                    Text(task.dueSummary(today: store.today))
                        .font(.subheadline)
                        .foregroundStyle(task.dueColor(today: store.today))
                }
                Spacer(minLength: 0)
                // The largest text sizes need the whole width to avoid breaking words.
                if !dynamicTypeSize.isAccessibilitySize {
                    Image(systemName: task.category.symbol)
                        .foregroundStyle(.secondary)
                        .accessibilityLabel(task.category.title)
                }
            }
        }
        .listRowInsets(EdgeInsets(top: 6, leading: 6, bottom: 6, trailing: 16))
        .swipeActions(edge: .trailing) {
            if task.schedule.needsAttention(on: store.today) {
                Button("Tomorrow", systemImage: "moon.zzz") {
                    withAnimation { store.snooze(task, days: 1) }
                }
                .tint(.indigo)
            }
        }
    }
}

/// Shown when iOS won't deliver reminders, because without them the app can't do its job.
private struct PermissionNotice: View {
    @Environment(TaskStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        switch store.permission {
        case .denied:
            notice("Notifications are turned off, so you won't hear about tasks that are due.") {
                Button("Open Settings") {
                    openURL(URL(string: UIApplication.openNotificationSettingsURLString)!)
                }
            }
        case .notDetermined:
            notice("Allow notifications to hear about tasks that are due.") {
                Button("Turn On Reminders") {
                    Task { await store.requestPermissionIfNeeded() }
                }
            }
        default:
            EmptyView()
        }
    }

    private func notice(_ message: String, @ViewBuilder action: () -> some View) -> some View {
        Section {
            Label(message, systemImage: "bell.slash")
            action()
        }
    }
}
