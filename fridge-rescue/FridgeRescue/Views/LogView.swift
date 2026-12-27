import SwiftData
import SwiftUI

/// What was eaten and what was thrown away.
struct LogView: View {
    @Environment(\.modelContext) private var context
    @Query(FoodItem.resolved) private var history: [FoodItem]

    private var stats: RescueStats {
        RescueStats(
            history.compactMap { item in
                guard let outcome = item.outcome, let date = item.resolvedOn else { return nil }
                return (outcome: outcome, on: date)
            },
            now: .now
        )
    }

    var body: some View {
        NavigationStack {
            Group {
                if history.isEmpty {
                    ContentUnavailableView(
                        "No history yet", systemImage: "chart.bar",
                        description: Text("Mark food as eaten or tossed and it will show up here.")
                    )
                } else {
                    List {
                        Section { StatsSummary(stats: stats) } header: {
                            Text("Last \(RescueStats.windowInDays) days")
                        }
                        Section {
                            ForEach(history) { row(for: $0) }
                        } header: {
                            Text("History")
                        } footer: {
                            Text("Swipe a food to put it back or delete it.")
                        }
                    }
                }
            }
            .navigationTitle("Log")
        }
    }

    private func row(for item: FoodItem) -> some View {
        HStack(spacing: 12) {
            Text(item.category.emoji)
                .font(.title3)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(item.name)
                if let date = item.resolvedOn {
                    Text(CalendarDay(date).label)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            if let outcome = item.outcome {
                Text(outcome.name)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(outcome.textColor)
            }
        }
        .accessibilityElement(children: .combine)
        .swipeActions(edge: .leading) { putBackButton(for: item) }
        .swipeActions(edge: .trailing) { deleteButton(for: item) }
        .contextMenu {
            putBackButton(for: item)
            deleteButton(for: item)
        }
    }

    private func putBackButton(for item: FoodItem) -> some View {
        Button("Put back", systemImage: "arrow.uturn.backward") {
            item.putBack()
            context.saveNow()
        }
        .tint(Color(.brandFill))
    }

    private func deleteButton(for item: FoodItem) -> some View {
        Button("Delete", systemImage: "xmark", role: .destructive) {
            context.delete(item)
            context.saveNow()
        }
    }
}

private struct StatsSummary: View {
    let stats: RescueStats

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                count(stats.eaten, label: "rescued", tint: Outcome.eaten.textColor)
                Spacer()
                count(stats.tossed, label: "tossed", tint: Outcome.tossed.textColor)
            }
            if let rate = stats.rescueRate {
                ProgressView(value: rate)
                    .tint(.accentColor)
                    .background(Outcome.tossed.buttonFill, in: .capsule)
                    .accessibilityHidden(true)
                Text("You ate \(rate.formatted(.percent.precision(.fractionLength(0)))) of the food you logged.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 6)
    }

    private func count(_ value: Int, label: String, tint: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(value, format: .number)
                .font(.largeTitle.bold().monospacedDigit())
                .foregroundStyle(tint)
            Text(label)
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }
}

#if DEBUG
#Preview {
    LogView()
        .modelContainer(DemoData.container)
}
#endif
