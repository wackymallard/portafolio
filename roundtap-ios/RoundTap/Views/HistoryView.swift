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

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(workout.title)
                    .font(.headline)
                Text(workout.dateText)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 2) {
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
