import SlotKit
import SwiftUI

struct MessageBubble: View {
    let text: String

    var body: some View {
        Text(text)
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(
                Color(.buttonFill),
                in: UnevenRoundedRectangle(
                    topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 6, topTrailingRadius: 22))
            .accessibilityIdentifier("message")
    }
}

struct SectionTitle: View {
    private let title: String

    init(_ title: String) {
        self.title = title
    }

    var body: some View {
        Text(title)
            .font(.title3.bold())
            .accessibilityAddTraits(.isHeader)
    }
}

struct FilledButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .foregroundStyle(.white)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(Color(.buttonFill), in: .rect(cornerRadius: 16))
            .opacity(configuration.isPressed || !isEnabled ? 0.6 : 1)
    }
}

/// Stays the same size with large text, so touching and holding shows the name in large type instead.
struct SquareButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .labelStyle(.iconOnly)
            .font(.title3)
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .foregroundStyle(.tint)
            .frame(width: 52, height: 52)
            .background(Color(.tertiarySystemFill), in: .rect(cornerRadius: 16))
            .opacity(configuration.isPressed ? 0.6 : 1)
            .accessibilityShowsLargeContentViewer { configuration.label }
    }
}

extension View {
    func card(verticalPadding: CGFloat = 16) -> some View {
        padding(.horizontal, 16)
            .padding(.vertical, verticalPadding)
            .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }
}

extension Int {
    /// Minutes as "45 min", "1 hr, 30 min" or "2 days".
    var durationText: String {
        Duration.seconds(self * 60).formatted(.units(allowed: [.days, .hours, .minutes], width: .abbreviated))
    }
}

extension AppModel {
    /// "9 AM - 5 PM", or "Varies" when some days are different.
    var hoursSummary: String {
        let hours = Set(preferences.week.filter(\.isOn).map { "\(clockText($0.start)) - \(clockText($0.end))" })
        return hours.count > 1 ? "Varies" : hours.first ?? "None"
    }

    /// Minutes after midnight as "9 AM".
    func clockText(_ minutes: Int) -> String {
        writer.time(Date(minutesAfterMidnight: minutes))
    }
}

extension Date {
    init(minutesAfterMidnight minutes: Int) {
        self = Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: .now)!
    }

    var minutesAfterMidnight: Int {
        let parts = Calendar.current.dateComponents([.hour, .minute], from: self)
        return parts.hour! * 60 + parts.minute!
    }
}
