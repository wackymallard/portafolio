import ReturnReminderCore
import SwiftUI

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(ReminderCenter.self) private var reminders
    @Environment(AppSettings.self) private var settings

    var body: some View {
        @Bindable var settings = settings
        NavigationStack {
            Form {
                if reminders.authorization == .denied { RemindersOffRow() }
                Section {
                    ForEach(AppSettings.reminderChoices, id: \.self) { days in
                        Toggle(label(for: days), isOn: Binding(
                            get: { settings.daysBefore.contains(days) },
                            set: { isOn in
                                if isOn { settings.daysBefore.insert(days) } else { settings.daysBefore.remove(days) }
                            }
                        ))
                    }
                    DatePicker("Time", selection: time, displayedComponents: .hourAndMinute)
                } header: {
                    Text("Remind me")
                } footer: {
                    if settings.daysBefore.isEmpty { Text("Nothing is selected, so you won’t get any reminders.") }
                }
                Section {
                    Stepper("\(settings.standardWindow) days", value: $settings.standardWindow, in: 1...365)
                } header: {
                    Text("Default return window")
                } footer: {
                    Text("Used for new receipts when neither the receipt nor the store gives a return window.")
                }
                Section {
                } footer: {
                    Text("Receipts are read and stored on this device. The app doesn’t send them anywhere.")
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .onDisappear { reminders.sync() }
        }
    }

    private var time: Binding<Date> {
        Binding {
            CalendarDay(.now).date(hour: settings.reminderMinute / 60, minute: settings.reminderMinute % 60)
        } set: { date in
            let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
            settings.reminderMinute = (parts.hour ?? 9) * 60 + (parts.minute ?? 0)
        }
    }

    private func label(for days: Int) -> String {
        switch days {
        case 0: "On the last day"
        case 1: "1 day before"
        default: "\(days) days before"
        }
    }
}
