import RoundKit
import SwiftUI

struct HistoryView: View {
    @Environment(WorkoutStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let workouts = store.logbook.finished
        NavigationStack {
            List {
                ForEach(workouts) { workout in
                    NavigationLink(value: workout) { HistoryRow(workout: workout) }
                }
                .onDelete { offsets in store.delete(offsets.map { workouts[$0] }) }
            }
            .overlay {
                if workouts.isEmpty {
                    ContentUnavailableView(
                        "No Workouts Yet", systemImage: "stopwatch",
                        description: Text("Finish a workout and its splits are kept here."))
                }
            }
            .navigationTitle("History")
            .navigationDestination(for: Workout.self) { WorkoutView(workout: $0) }
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}

private struct HistoryRow: View {
    let workout: Workout
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        // Side by side, the largest sizes would break words in two.
        let isStacked = textSize.isAccessibilitySize
        let layout = isStacked
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout())

        layout {
            VStack(alignment: .leading, spacing: 2) {
                Text(workout.title)
                    .font(.headline)
                Text(workout.dateText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            if !isStacked { Spacer() }
            VStack(alignment: isStacked ? .leading : .trailing, spacing: 2) {
                Text(workout.roundEnds.count.roundsText)
                    .font(.headline)
                Text(workout.timeOfLastRound.clockText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .accessibilityLabel(workout.timeOfLastRound.spokenTime)
            }
            .monospacedDigit()
        }
        .accessibilityElement(children: .combine)
    }
}
