import RoundKit
import SwiftUI

/// The score and splits of a finished workout.
struct WorkoutView: View {
    let workout: Workout
    /// Offered only right after finishing.
    var onResume: (() -> Void)?

    @Environment(WorkoutStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var name: String

    init(workout: Workout, onResume: (() -> Void)? = nil) {
        self.workout = workout
        self.onResume = onResume
        _name = State(initialValue: workout.name)
    }

    var body: some View {
        List {
            Section {
                Score(workout: workout)
                    .listRowBackground(Color.clear)
                    // Lines up with the text in the rows below, clear of the rounded corners.
                    .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 8, trailing: 20))
            }
            Section {
                TextField("Name this workout", text: $name)
                    .submitLabel(.done)
                    .onChange(of: name) { _, name in store.rename(workout, to: name) }
            }
            Section {
                SplitList(workout: workout)
            } footer: {
                Text(notes)
            }
        }
        .navigationTitle(workout.dateText)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let onResume {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Resume", action: onResume)
                        .accessibilityHint("Goes back to the workout, with the clock still running")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }

    private var notes: String {
        var notes: [String] = []
        if let fastest = workout.fastestRound {
            notes.append("Round \(fastest.number) was the fastest.")
        }
        if workout.unfinishedRound > 0 {
            notes.append("Stopped \(workout.unfinishedRound.clockText) after round \(workout.roundEnds.count).")
        }
        return notes.joined(separator: " ")
    }
}

private struct Score: View {
    let workout: Workout

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 20) { figures }
            VStack(alignment: .leading, spacing: 12) { figures }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var figures: some View {
        Figure(label: workout.roundEnds.count == 1 ? "Round" : "Rounds", value: "\(workout.roundEnds.count)")
        Figure(label: "Time", value: workout.timeOfLastRound.clockText, spoken: workout.timeOfLastRound.spokenTime)
        if let average = workout.averageSplit, workout.roundEnds.count > 1 {
            Figure(label: "Average", value: average.clockText, spoken: average.spokenTime)
        }
    }
}

private struct Figure: View {
    let label: String
    let value: String
    var spoken: String?
    @ScaledMetric(relativeTo: .largeTitle) private var size = 56

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(value)
                .font(.scoreboard(size))
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .lineLimit(1)
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(spoken ?? value)
    }
}

/// A row per round. The bars start at zero, so their lengths compare honestly.
private struct SplitList: View {
    let workout: Workout

    @Environment(\.dynamicTypeSize) private var textSize
    @ScaledMetric private var numberWidth = 28
    @ScaledMetric private var timeWidth = 62

    var body: some View {
        let rounds = workout.rounds
        let slowest = rounds.map(\.split).max() ?? 0
        let fastest = workout.fastestRound

        // The largest sizes have no room for columns, so there each row names its own times.
        if !textSize.isAccessibilitySize {
            HStack(spacing: 12) {
                Text("Round")
                Spacer(minLength: 0)
                Text("Split").frame(minWidth: timeWidth, alignment: .trailing)
                Text("Total").frame(minWidth: timeWidth, alignment: .trailing)
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
            .accessibilityHidden(true)
        }

        ForEach(rounds) { round in
            let isFastest = round == fastest
            Group {
                if textSize.isAccessibilitySize {
                    stackedRow(round)
                } else {
                    row(round, share: slowest > 0 ? Double(round.split) / Double(slowest) : 0, isFastest: isFastest)
                }
            }
            .monospacedDigit()
            .lineLimit(1)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Round \(round.number)")
            .accessibilityValue(
                "\(round.split.spokenTime)\(isFastest ? ", fastest" : ""), total \(round.total.spokenTime)")
        }
    }

    private func stackedRow(_ round: Round) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text("Round \(round.number)")
            Text(round.split.clockText)
                .fontWeight(.semibold)
            Text("Total \(round.total.clockText)")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
    }

    private func row(_ round: Round, share: Double, isFastest: Bool) -> some View {
        HStack(spacing: 12) {
            Text("\(round.number)")
                .frame(minWidth: numberWidth, alignment: .leading)
            Bar(share: share, isHighlighted: isFastest)
            Text(round.split.clockText)
                .fontWeight(.semibold)
                .frame(minWidth: timeWidth, alignment: .trailing)
            Text(round.total.clockText)
                .foregroundStyle(.secondary)
                .frame(minWidth: timeWidth, alignment: .trailing)
        }
    }
}

private struct Bar: View {
    let share: Double
    let isHighlighted: Bool

    var body: some View {
        GeometryReader { space in
            UnevenRoundedRectangle(bottomTrailingRadius: 4, topTrailingRadius: 4)
                .fill(isHighlighted ? Color.accentColor : Color(.systemGray))
                .frame(width: max(2, space.size.width * share))
        }
        .frame(height: 14)
    }
}
