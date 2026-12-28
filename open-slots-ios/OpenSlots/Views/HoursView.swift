import SlotKit
import SwiftUI

struct HoursView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        Form {
            Section {
                ForEach(weekdays, id: \.self) { index in
                    DayHours(name: names[index], day: $model.preferences.week[index])
                }
            } footer: {
                Text("For lunch or other breaks, add a repeating event to your calendar.")
            }

            if let first = weekdays.first(where: { model.preferences.week[$0].isOn }) {
                Button("Use \(names[first])'s Hours Every Day") {
                    let hours = model.preferences.week[first]
                    for index in weekdays {
                        model.preferences.week[index].start = hours.start
                        model.preferences.week[index].end = hours.end
                    }
                }
            }
        }
        .navigationTitle("Working Hours")
        .navigationBarTitleDisplayMode(.inline)
    }

    private var names: [String] { Calendar.current.standaloneWeekdaySymbols }

    /// Positions in the saved week, in the order this region writes it.
    private var weekdays: [Int] {
        (0..<7).map { ($0 + Calendar.current.firstWeekday - 1) % 7 }
    }
}

private struct DayHours: View {
    @Environment(\.dynamicTypeSize) private var textSize
    let name: String
    @Binding var day: WorkDay

    var body: some View {
        // Not ViewThatFits: a Form measures it wrong and lets the rows cover each other.
        let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout())
        VStack(alignment: .leading, spacing: 8) {
            Toggle(name, isOn: $day.isOn)
            if day.isOn {
                layout { pickers }
                if day.endsNextDay {
                    Text("Ends the next day")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
        }
    }

    @ViewBuilder private var pickers: some View {
        DatePicker("\(name) from", selection: time($day.start), displayedComponents: .hourAndMinute)
            .labelsHidden()
        Text("to").foregroundStyle(.secondary)
        DatePicker("\(name) to", selection: time($day.end), displayedComponents: .hourAndMinute)
            .labelsHidden()
    }

    private func time(_ minutes: Binding<Int>) -> Binding<Date> {
        Binding {
            Date(minutesAfterMidnight: minutes.wrappedValue)
        } set: {
            minutes.wrappedValue = $0.minutesAfterMidnight
        }
    }
}
