import SwiftUI
import VaultKit

struct SettingsView: View {
    @Environment(VaultStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    @AppStorage(AppSettings.reminderMinutesKey) private var reminderMinutes = 540
    @AppStorage(AppSettings.leadDaysKey) private var leadDays = LeadDays.standard
    @State private var testWasSent = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach(LeadDays.options, id: \.self) { days in
                        Toggle(title(for: days), isOn: isOn(days))
                    }
                    DatePicker("Time", selection: reminderTime, displayedComponents: .hourAndMinute)
                } header: {
                    Text("Remind me")
                } footer: {
                    if leadDays.days.isEmpty {
                        Text("You won't get any reminders.")
                    } else {
                        Text("Reminders arrive at this time wherever you are.")
                    }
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

                Section("Privacy") {
                    Text("Receipts are read on this iPhone and stay on it and in its backups. Nothing is sent anywhere.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
            .onChange(of: reminderMinutes) { sync() }
            .onChange(of: leadDays) { sync() }
        }
    }

    private func title(for days: Int) -> String {
        days == 0 ? "On the last day" : "\(days) days before it ends"
    }

    private func isOn(_ days: Int) -> Binding<Bool> {
        Binding {
            leadDays.days.contains(days)
        } set: { isOn in
            if isOn { leadDays.days.insert(days) } else { leadDays.days.remove(days) }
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
