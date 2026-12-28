import SlotKit
import SwiftUI

/// The main screen: the finished message on top, then everything that shapes it.
struct OpeningsView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationStack {
            ScrollView {
                if model.hasLoaded {
                    VStack(alignment: .leading, spacing: 28) {
                        messageSection
                        OfferCard()
                        daysSection
                    }
                    .padding(.horizontal, 20)
                    .padding(.top, 4)
                    .padding(.bottom, 24)
                }
            }
            .background(Color(.systemGroupedBackground))
            .safeAreaInset(edge: .bottom) {
                if let message = model.message { SendBar(message: message) }
            }
            .navigationTitle("Open Slots")
            .toolbar {
                NavigationLink {
                    SettingsView()
                } label: {
                    Label("Settings", systemImage: "gearshape")
                }
            }
        }
    }

    private var messageSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    SectionTitle("Your message").fixedSize()
                    Spacer()
                    editWording.fixedSize()
                }
                VStack(alignment: .leading) {
                    SectionTitle("Your message")
                    editWording
                }
            }
            if let message = model.message {
                MessageBubble(text: message)
            } else {
                Text(hasOpenings ? "Nothing chosen yet. Tap a time below to offer it." : noOpeningsText)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .card()
            }
        }
    }

    private var editWording: some View {
        NavigationLink("Edit Wording") { WordingView() }
            .font(.subheadline)
    }

    private var daysSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(model.preferences.style == .times ? "Times to offer" : "Free time to offer")
            ForEach(model.days) { DayCard(day: $0) }
        }
    }

    private var hasOpenings: Bool {
        model.days.contains { !$0.openings.isEmpty }
    }

    private var noOpeningsText: String {
        model.days.isEmpty
            ? "You have no working days in this period. Look further ahead or change your working hours."
            : "You're fully booked in this period. Look further ahead or try a shorter appointment."
    }
}

/// What kind of appointment, and when to look.
private struct OfferCard: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        VStack(spacing: 6) {
            row("Appointment length") {
                Picker("Appointment length", selection: $model.preferences.length) {
                    ForEach([15, 30, 45, 60, 90, 120, 180, 240], id: \.self) { Text($0.durationText).tag($0) }
                }
            }
            Divider()
            row("Starting") {
                DatePicker("Starting", selection: $model.startDate, in: model.today..., displayedComponents: .date)
                    .labelsHidden()
            }
            Divider()
            row("Look ahead") {
                Picker("Look ahead", selection: $model.preferences.daysAhead) {
                    ForEach([1, 3, 5, 7, 14], id: \.self) { Text($0 == 1 ? "1 day" : "\($0) days").tag($0) }
                }
            }
            Divider()
            NavigationLink {
                HoursView()
            } label: {
                row("Working hours") {
                    HStack(spacing: 6) {
                        Text(model.hoursSummary)
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold))
                    }
                    .foregroundStyle(.tint)
                    .padding(.trailing, 12)
                }
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .combine)
            Picker("Write as", selection: $model.preferences.style) {
                Text("Times").tag(Preferences.Style.times)
                Text("Time ranges").tag(Preferences.Style.ranges)
            }
            .pickerStyle(.segmented)
            .padding(.vertical, 8)
        }
        .card(verticalPadding: 8)
    }

    /// Puts the control under its name when large text doesn't leave room beside it.
    private func row(_ title: String, @ViewBuilder control: () -> some View) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack {
                Text(title).fixedSize()
                Spacer(minLength: 12)
                control().fixedSize()
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                control()
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 44)
        .contentShape(.rect)
    }
}

private struct DayCard: View {
    @Environment(AppModel.self) private var model
    @ScaledMetric(relativeTo: .subheadline) private var timeWidth = 92.0
    @ScaledMetric(relativeTo: .subheadline) private var rangeWidth = 142.0
    let day: OpenDay

    var body: some View {
        let picks = model.picks(for: day)
        let writer = model.writer
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(writer.day(day.date))
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                if day.openings.isEmpty {
                    Text("No openings").foregroundStyle(.secondary)
                } else if picks.isEmpty {
                    Button("Suggest") { model.restoreSuggestions(for: day) }
                        .accessibilityLabel("Suggest times for \(writer.day(day.date))")
                } else {
                    Button("Clear") { model.clear(day) }
                        .accessibilityLabel("Clear \(writer.day(day.date))")
                }
            }
            .font(.subheadline)

            if !day.allDayEvents.isEmpty {
                Label("All day: \(day.allDayEvents.joined(separator: ", "))", systemImage: "calendar")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }

            if !day.openings.isEmpty {
                let width = model.preferences.style == .times ? timeWidth : rangeWidth
                LazyVGrid(columns: [GridItem(.adaptive(minimum: width), spacing: 8)], spacing: 8) {
                    ForEach(day.openings, id: \.self) { opening in
                        let isPicked = picks.contains(opening)
                        Button(writer.text(opening)) { model.toggle(opening, on: day) }
                            .buttonStyle(ChipStyle(isPicked: isPicked))
                            .accessibilityLabel("\(writer.day(day.date)), \(writer.text(opening))")
                            .accessibilityAddTraits(isPicked ? .isSelected : [])
                    }
                }
                .sensoryFeedback(.selection, trigger: picks)
            }
        }
        .card()
    }
}

private struct ChipStyle: ButtonStyle {
    let isPicked: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(isPicked ? .semibold : .regular))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity, minHeight: 44)
            .foregroundStyle(isPicked ? Color.white : .primary)
            .background(isPicked ? Color(.buttonFill) : Color(.tertiarySystemFill), in: .rect(cornerRadius: 12))
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}
