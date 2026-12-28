import SlotKit
import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        Form {
            Section {
                Picker("Times per day", selection: $model.preferences.timesPerDay) {
                    ForEach(1...6, id: \.self) { Text("\($0)").tag($0) }
                    Text("All").tag(0)
                }
                Picker("Start on", selection: $model.preferences.startEvery) {
                    Text("The hour").tag(60)
                    Text("The half hour").tag(30)
                    Text("The quarter hour").tag(15)
                }
            } header: {
                Text("Suggested times")
            } footer: {
                Text("Suggestions are spread over the day. You can always tap others.")
            }

            Section {
                Picker("Gap between appointments", selection: $model.preferences.gap) {
                    Text("None").tag(0)
                    ForEach([5, 10, 15, 30, 45, 60, 90], id: \.self) { Text($0.durationText).tag($0) }
                }
                Picker("Earliest from now", selection: $model.preferences.notice) {
                    Text("Any time").tag(0)
                    ForEach([60, 120, 240, 720, 1440, 2880], id: \.self) { Text($0.durationText).tag($0) }
                }
            } header: {
                Text("Breathing room")
            } footer: {
                Text("The gap is kept free before and after everything on your calendar, for travel or preparation.")
            }

            Section {
                ForEach(model.calendars) { calendar in
                    Toggle(isOn: counts(calendar)) {
                        HStack(spacing: 12) {
                            Circle().fill(calendar.color).frame(width: 12, height: 12)
                            VStack(alignment: .leading) {
                                Text(calendar.title)
                                Text(calendar.account).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            } header: {
                Text("Calendars that make you busy")
            } footer: {
                Text("Events marked as free, and invitations you declined, never count.")
            }

            Section("Privacy") {
                Text("Your calendar is read on this iPhone and isn't sent anywhere. Messages contain only dates and times, never what's on your calendar.")
            }
        }
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func counts(_ calendar: CalendarInfo) -> Binding<Bool> {
        Binding {
            !model.preferences.ignoredCalendars.contains(calendar.id)
        } set: { isOn in
            if isOn {
                model.preferences.ignoredCalendars.remove(calendar.id)
            } else {
                model.preferences.ignoredCalendars.insert(calendar.id)
            }
        }
    }
}
