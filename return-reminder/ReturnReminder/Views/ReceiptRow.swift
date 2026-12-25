import ReturnReminderCore
import SwiftUI

struct ReceiptRow: View {
    let receipt: Receipt
    let today: CalendarDay

    @ScaledMetric(relativeTo: .title2) private var countWidth = 52

    private var daysLeft: Int { today.days(until: receipt.deadline) }

    var body: some View {
        HStack(spacing: 14) {
            leading.frame(width: countWidth)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(receipt.merchant).font(.headline)
                    Spacer(minLength: 8)
                    if let total = receipt.formattedTotal {
                        Text(total).font(.subheadline).monospacedDigit().foregroundStyle(.secondary)
                    }
                }
                if !receipt.note.isEmpty {
                    Text(receipt.note).font(.subheadline).lineLimit(1)
                }
                Text(detail).font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var leading: some View {
        switch receipt.status {
        case .returned:
            Image(systemName: "checkmark.circle.fill").font(.title2).foregroundStyle(.green).accessibilityHidden(true)
        case .kept:
            Image(systemName: "bag.circle.fill").font(.title2).foregroundStyle(.secondary).accessibilityHidden(true)
        case .active where daysLeft < 0:
            Image(systemName: "clock.badge.xmark").font(.title2).foregroundStyle(.secondary).accessibilityHidden(true)
        case .active:
            VStack(spacing: 0) {
                Text(daysLeft, format: .number)
                    .font(.system(.title, design: .rounded, weight: .bold))
                    .monospacedDigit()
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text(daysLeft == 1 ? "day left" : "days left")
                    .font(.caption2)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .foregroundStyle(Urgency(daysLeft: daysLeft).color)
        }
    }

    private var detail: String {
        switch receipt.status {
        case .returned: "Returned"
        case .kept: "Kept"
        case .active where daysLeft < 0: "Ended \(receipt.deadline.shortText)"
        case .active where daysLeft == 0: "Return today"
        case .active: "Return by \(receipt.deadline.shortText)"
        }
    }
}
