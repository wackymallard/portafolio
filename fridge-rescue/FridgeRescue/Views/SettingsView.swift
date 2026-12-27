import SwiftUI

struct SettingsView: View {
    @Environment(ReminderCenter.self) private var reminders
    @AppStorage(ReminderSettings.storageKey) private var settings = ReminderSettings()
    @State private var testStatus: String?

    var body: some View {
        NavigationStack {
            Form {
                if reminders.permission == .denied && settings.isOn {
                    Section { NotificationsOffNotice() }
                }

                Section {
                    Toggle("Reminders", isOn: $settings.isOn)
                    if settings.isOn {
                        DatePicker("Time", selection: time, displayedComponents: .hourAndMinute)
                        LabeledContent("Next reminder", value: nextReminder)
                    }
                } footer: {
                    Text("You get one reminder a day at most. It lists everything that needs using up.")
                }

                if settings.isOn {
                    Section {
                        ForEach(ReminderSettings.leadDayChoices, id: \.self) { days in
                            Toggle(ReminderSettings.leadDayName(days), isOn: includes(days))
                        }
                    } header: {
                        Text("When to remind")
                    } footer: {
                        if settings.leadDays.isEmpty {
                            Text("Turn on at least one, or you won’t get any reminders.")
                        }
                    }

                    Section {
                        Button("Send a test reminder", action: sendTest)
                            .disabled(reminders.permission == .denied)
                    } footer: {
                        if let testStatus { Text(testStatus) }
                    }
                }

                Section {
                } footer: {
                    Text("Your food list stays on this iPhone. Fridge Rescue has no account and collects nothing.")
                }
            }
            .navigationTitle("Settings")
            .onChange(of: settings.isOn) { _, isOn in
                if isOn { Task { await reminders.requestPermissionIfNeeded() } }
            }
        }
    }

    private var nextReminder: String {
        guard let next = reminders.next else { return "None scheduled" }
        return next.day.label
    }

    private var time: Binding<Date> {
        Binding {
            CalendarDay(.now).date(hour: settings.hour, minute: settings.minute)
        } set: {
            let parts = Calendar.current.dateComponents([.hour, .minute], from: $0)
            settings.hour = parts.hour ?? settings.hour
            settings.minute = parts.minute ?? settings.minute
        }
    }

    private func includes(_ days: Int) -> Binding<Bool> {
        Binding {
            settings.leadDays.contains(days)
        } set: { isIncluded in
            if isIncluded {
                settings.leadDays.insert(days)
            } else {
                settings.leadDays.remove(days)
            }
        }
    }

    private func sendTest() {
        Task {
            await reminders.requestPermissionIfNeeded()
            guard reminders.permission == .granted else { return }
            do {
                try await reminders.sendTest()
                testStatus = "On its way. It arrives in about 5 seconds."
            } catch {
                testStatus = "The test couldn’t be sent: \(error.localizedDescription)"
            }
        }
    }
}

/// Shown when the user has blocked notifications, since the app cannot remind them without it.
struct NotificationsOffNotice: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Notifications are off", systemImage: "bell.slash.fill")
                .font(.headline)
            Text("Fridge Rescue can’t remind you until you allow them.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Button("Open iOS Settings") {
                if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
            }
        }
        .padding(.vertical, 4)
    }
}

#if DEBUG
#Preview {
    SettingsView()
        .environment(ReminderCenter())
}
#endif
