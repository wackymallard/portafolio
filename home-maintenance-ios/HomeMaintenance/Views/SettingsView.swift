import MaintenanceKit
import SwiftUI

struct SettingsView: View {
    @Environment(TaskStore.self) private var store
    @Environment(\.openURL) private var openURL
    @AppStorage(AppSettings.reminderMinutesKey) private var reminderMinutes = 540
    @AppStorage(AppSettings.overdueIntervalKey) private var overdueInterval = 3
    @AppStorage(AppSettings.southernHemisphereKey) private var southernHemisphere = false
    @State private var testWasSent = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    DatePicker("Remind me at", selection: reminderTime, displayedComponents: .hourAndMinute)
                    Picker("When overdue", selection: $overdueInterval) {
                        Text("Remind every day").tag(1)
                        Text("Every 3 days").tag(3)
                        Text("Every week").tag(7)
                        Text("Don't remind again").tag(0)
                    }
                } header: {
                    Text("Reminders")
                } footer: {
                    Text("Reminders arrive at this time wherever you are.")
                }

                Section {
                    switch store.permission {
                    case .denied:
                        Button("Turn On Notifications in Settings") {
                            openURL(URL(string: UIApplication.openNotificationSettingsURLString)!)
                        }
                    case .notDetermined:
                        Button("Turn On Reminders") {
                            Task { await store.requestPermissionIfNeeded() }
                        }
                    default:
                        Button("Send a Test Reminder") {
                            testWasSent = true
                            Task { await store.sendTestReminder() }
                        }
                    }
                } footer: {
                    if testWasSent { Text("It should arrive in about 5 seconds.") }
                }

                Section {
                    Picker("Hemisphere", selection: $southernHemisphere) {
                        Text("Northern").tag(false)
                        Text("Southern").tag(true)
                    }
                } header: {
                    Text("Seasons")
                } footer: {
                    Text("Sets the first due date of seasonal jobs you add from the list. Tasks you already have don't change.")
                }

                Section("Privacy") {
                    Text("Your tasks and history stay on this iPhone and in its backups. Nothing is sent anywhere.")
                }
            }
            .navigationTitle("Settings")
            .onChange(of: reminderMinutes) { sync() }
            .onChange(of: overdueInterval) { sync() }
        }
    }

    private var reminderTime: Binding<Date> {
        Binding {
            let time = TimeOfDay(minutesSinceMidnight: reminderMinutes)
            return Calendar.current.date(bySettingHour: time.hour, minute: time.minute, second: 0, of: Date())
                ?? Date()
        } set: {
            reminderMinutes = TimeOfDay($0).minutesSinceMidnight
        }
    }

    private func sync() {
        Task { await store.syncReminders() }
    }
}
