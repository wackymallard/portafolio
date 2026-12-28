import RoundKit
import SwiftUI

/// The whole app during a workout: one big button, with Undo and Finish out of its way.
struct CounterView: View {
    @Environment(WorkoutStore.self) private var store
    @Environment(\.verticalSizeClass) private var height
    @State private var showsHistory = false

    var body: some View {
        @Bindable var store = store
        let isLandscape = height == .compact
        let layout = isLandscape ? AnyLayout(HStackLayout(spacing: 12)) : AnyLayout(VStackLayout(spacing: 12))

        layout {
            RoundButton(workout: store.current, isLandscape: isLandscape, action: tap)
            controls(isLandscape: isLandscape)
        }
        .padding(12)
        .background(.black)
        .sensoryFeedback(trigger: roundCount) { old, new in
            guard let new else { return .success }
            return new > old ?? -1 ? .impact(weight: .heavy) : .impact(weight: .light)
        }
        .task(id: roundCount) { await keepScreenOn() }
        .sheet(item: $store.justFinished) { workout in
            NavigationStack {
                WorkoutView(workout: workout, onResume: { store.resume(workout) })
            }
        }
        .sheet(isPresented: $showsHistory) { HistoryView() }
        .alert("Something Went Wrong", isPresented: hasProblem) {
            Button("OK") {}
        } message: {
            Text(store.problem ?? "")
        }
    }

    /// Nil when no workout is running.
    private var roundCount: Int? { store.current?.roundEnds.count }

    private var hasProblem: Binding<Bool> {
        Binding { store.problem != nil } set: { if !$0 { store.problem = nil } }
    }

    private func controls(isLandscape: Bool) -> some View {
        let layout = isLandscape ? AnyLayout(VStackLayout(spacing: 12)) : AnyLayout(HStackLayout(spacing: 12))
        return layout {
            if let roundCount {
                Button("Undo", systemImage: "arrow.uturn.backward") { store.undoRound() }
                    .disabled(roundCount == 0)
                    .accessibilityHint("Takes back the last round")
                if roundCount == 0 {
                    Button("Cancel", systemImage: "xmark") { store.finish() }
                } else {
                    Button("Finish", systemImage: "stop.fill") { store.finish() }
                }
            } else {
                Button("History", systemImage: "list.bullet") { showsHistory = true }
            }
        }
        .buttonStyle(ControlButtonStyle(fillsHeight: isLandscape))
        .frame(width: isLandscape ? 150 : nil)
    }

    private func tap() {
        guard store.tap(), UIAccessibility.isVoiceOverRunning, let round = store.current?.rounds.last
        else { return }
        AccessibilityNotification.Announcement("Round \(round.number), \(round.split.spokenTime)").post()
    }

    /// Nobody can wake a phone with chalky hands. After an hour without a tap the workout
    /// was probably forgotten, so the screen may turn off again. The clock keeps going.
    private func keepScreenOn() async {
        UIApplication.shared.isIdleTimerDisabled = store.current != nil
        guard store.current != nil else { return }
        try? await Task.sleep(for: .seconds(3600))
        if !Task.isCancelled { UIApplication.shared.isIdleTimerDisabled = false }
    }
}

private struct ControlButtonStyle: ButtonStyle {
    let fillsHeight: Bool
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.title3.weight(.semibold))
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: 64, maxHeight: fillsHeight ? .infinity : nil)
            .foregroundStyle(.white.opacity(isEnabled ? 1 : 0.35))
            .background(Color.control, in: .rect(cornerRadius: 24, style: .continuous))
            .opacity(configuration.isPressed ? 0.6 : 1)
            .dynamicTypeSize(...DynamicTypeSize.accessibility2)
    }
}
