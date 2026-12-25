import SwiftUI

struct RootView: View {
    private enum Tab { case upcoming, history, settings }

    @Environment(TaskStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @State private var tab = Tab.upcoming
    @State private var upcomingPath: [MaintenanceTask] = []

    var body: some View {
        TabView(selection: $tab) {
            UpcomingView(path: $upcomingPath)
                .tabItem { Label("Upcoming", systemImage: "checklist") }
                .tag(Tab.upcoming)
            HistoryView()
                .tabItem { Label("History", systemImage: "clock.arrow.circlepath") }
                .tag(Tab.history)
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
                .tag(Tab.settings)
        }
        .onChange(of: scenePhase, initial: true) {
            if scenePhase == .active { refresh() }
        }
        .onReceive(
            NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)
        ) { _ in
            refresh()
        }
        .onChange(of: store.taskToOpen, initial: true) {
            guard let task = store.taskToOpen else { return }
            tab = .upcoming
            upcomingPath = [task]
            store.taskToOpen = nil
        }
        .alert(
            "Your change wasn't saved",
            isPresented: Binding(get: { store.saveError != nil }, set: { if !$0 { store.saveError = nil } })
        ) {
            Button("OK") {}
        } message: {
            Text(store.saveError ?? "")
        }
    }

    private func refresh() {
        Task { await store.refresh() }
    }
}
