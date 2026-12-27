import SwiftData
import SwiftUI

struct RootView: View {
    @Environment(\.scenePhase) private var scenePhase
    @Environment(ReminderCenter.self) private var reminders
    @AppStorage(ReminderSettings.storageKey) private var settings = ReminderSettings()
    @Query(FoodItem.tracked) private var foods: [FoodItem]
    @State private var today = CalendarDay(.now)

    /// Everything that decides which reminders should exist. A change to any of it triggers a sync.
    private struct ReminderInputs: Equatable {
        var foods: [ReminderCandidate]
        var settings: ReminderSettings
        var permission: ReminderCenter.Permission
        var today: CalendarDay
    }

    private var reminderInputs: ReminderInputs {
        ReminderInputs(
            foods: foods.filter(\.remindersOn).map(\.reminderCandidate),
            settings: settings, permission: reminders.permission, today: today
        )
    }

    var body: some View {
        TabView {
            FoodListView(today: today)
                .tabItem { Label("Food", systemImage: "refrigerator") }
            LogView()
                .tabItem { Label("Log", systemImage: "chart.bar") }
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape") }
        }
        .onChange(of: reminderInputs) { syncReminders() }
        .onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active else { return }
            today = CalendarDay(.now)
            Task {
                await reminders.refreshPermission()
                syncReminders()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in
            today = CalendarDay(.now)
        }
    }

    private func syncReminders() {
        let inputs = reminderInputs
        guard inputs.permission != .unknown else { return }
        reminders.sync(ReminderPlanner.plan(inputs.foods, settings: inputs.settings, now: .now))
    }
}

#if DEBUG
#Preview {
    RootView()
        .environment(ReminderCenter())
        .modelContainer(DemoData.container)
}
#endif
