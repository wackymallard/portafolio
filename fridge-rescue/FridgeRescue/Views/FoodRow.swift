import SwiftUI

struct FoodRow: View {
    let item: FoodItem
    let today: CalendarDay

    private var daysLeft: Int { today.days(until: item.expiry) }

    var body: some View {
        HStack(spacing: 14) {
            DaysLeftTile(daysLeft: daysLeft)
            VStack(alignment: .leading, spacing: 3) {
                Text(item.name)
                    .font(.headline)
                HStack(spacing: 5) {
                    Image(systemName: item.location.symbol)
                    Text(detail)
                    if !item.remindersOn {
                        Image(systemName: "bell.slash")
                    }
                }
                .font(.subheadline)
                .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            Text(item.category.emoji)
                .font(.title2)
        }
        .padding(.vertical, 2)
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }

    private var detail: String {
        [item.expiry.label, item.quantity].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    private var accessibilityText: String {
        let parts = [
            item.name, Urgency.phrase(daysLeft: daysLeft), item.quantity, item.location.name,
            item.remindersOn ? "" : "reminders off",
        ]
        return parts.filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

/// The number of days left, like the date stamp on a package.
private struct DaysLeftTile: View {
    let daysLeft: Int
    @ScaledMetric(relativeTo: .title2) private var side = 50

    var body: some View {
        let urgency = Urgency(daysLeft: daysLeft)
        VStack(spacing: -1) {
            Text(daysLeft, format: .number)
                .font(.title2.bold().monospacedDigit())
            Text(abs(daysLeft) == 1 ? "day" : "days")
                .font(.caption2.weight(.semibold))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .padding(.horizontal, 4)
        .frame(width: side, height: side)
        .foregroundStyle(urgency.tileText)
        .background(urgency.tileFill, in: .rect(cornerRadius: 11))
    }
}
