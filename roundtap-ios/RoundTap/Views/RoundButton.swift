import RoundKit
import SwiftUI

/// Starts the workout, then counts its rounds.
struct RoundButton: View {
    /// Nil before the start.
    let workout: Workout?
    let isLandscape: Bool
    let action: () -> Void

    var body: some View {
        // Ticks on the workout's own seconds, so both clocks change together.
        TimelineView(.periodic(from: workout?.startedAt ?? .now, by: 1)) { timeline in
            Button(action: action) {
                Group {
                    if let workout {
                        RunningLabel(workout: workout, now: timeline.date, isLandscape: isLandscape)
                    } else {
                        ReadyLabel()
                    }
                }
                .padding(isLandscape ? 20 : 24)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                // The numbers are already huge, so only the small text needs room to grow.
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
            }
            .buttonStyle(PlateButtonStyle(plate: .after(rounds: workout?.roundEnds.count)))
            .accessibilityLabel(workout == nil ? "Start workout" : "Count round")
            .accessibilityValue(workout.map { spokenValue($0, at: timeline.date) } ?? "")
            .accessibilityAddTraits(workout == nil ? [] : .updatesFrequently)
        }
    }

    private func spokenValue(_ workout: Workout, at date: Date) -> String {
        "\(workout.roundEnds.count.roundsText) done, \(workout.elapsed(at: date).spokenTime)"
    }
}

private struct ReadyLabel: View {
    var body: some View {
        VStack(spacing: 8) {
            FittedNumber(text: "START")
            Text("Tap again after every round")
                .font(.title3.weight(.semibold))
                .multilineTextAlignment(.center)
        }
    }
}

private struct RunningLabel: View {
    let workout: Workout
    let now: Date
    let isLandscape: Bool

    var body: some View {
        if isLandscape {
            HStack(spacing: 20) {
                count
                VStack(alignment: .leading, spacing: 8) {
                    clock
                    Spacer(minLength: 0)
                    currentRound
                    lastSplit
                }
                .fixedSize(horizontal: true, vertical: false)
            }
        } else {
            VStack(spacing: 8) {
                clock
                count
                HStack(alignment: .top) {
                    currentRound
                    Spacer()
                    lastSplit
                }
                .padding(.top, 8)
            }
        }
    }

    private var clock: some View {
        Text(workout.elapsed(at: now).clockText)
            .font(.scoreboard(76))
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }

    private var count: some View {
        VStack(spacing: 0) {
            FittedNumber(text: "\(workout.roundEnds.count)")
            Text(workout.roundEnds.count == 1 ? "round done" : "rounds done")
                .font(.title2.weight(.bold))
        }
    }

    private var currentRound: some View {
        LabeledTime(label: "Round \(workout.roundEnds.count + 1)", seconds: workout.currentRound(at: now))
    }

    @ViewBuilder private var lastSplit: some View {
        if let last = workout.rounds.last {
            LabeledTime(label: "Last round", seconds: last.split)
        }
    }
}

private struct LabeledTime: View {
    let label: String
    let seconds: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(label)
                .font(.headline)
            Text(seconds.clockText)
                .font(.scoreboard(48))
                .monospacedDigit()
        }
        .lineLimit(1)
    }
}

/// Text as large as the space it's given.
private struct FittedNumber: View {
    let text: String

    var body: some View {
        GeometryReader { space in
            Text(text)
                // Digits are about 0.7 of the font size tall. The empty part of the line
                // around them can stick out without touching anything.
                .font(.scoreboard(space.size.height * 1.15))
                .lineLimit(1)
                .minimumScaleFactor(0.1)
                .fixedSize(horizontal: false, vertical: true)
                .frame(width: space.size.width, height: space.size.height)
        }
    }
}

private struct PlateButtonStyle: ButtonStyle {
    let plate: Plate
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(plate.ink)
            .background(plate.fill, in: .rect(cornerRadius: 44, style: .continuous))
            .contentShape(.rect(cornerRadius: 44, style: .continuous))
            // iOS animates whatever a button changes when it's released. The number and color
            // have to change at once, because halfway between two rounds neither can be read.
            .transaction { $0.animation = nil }
            .animation(.easeOut(duration: 0.12)) { button in
                button
                    .brightness(configuration.isPressed ? -0.08 : 0)
                    .scaleEffect(configuration.isPressed && !reduceMotion ? 0.97 : 1)
            }
    }
}
