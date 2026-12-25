import RoutineKit
import SwiftUI

struct EventRow: View {
    let event: CareEvent
    @Environment(RoutineStore.self) private var store

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: event.kind.symbol)
                .font(.footnote.weight(.semibold))
                .foregroundStyle(event.kind.tint)
                .frame(width: 34, height: 34)
                .background(event.kind.tint.opacity(0.15), in: .circle)
                .accessibilityHidden(true)
            Text("**\(store.routine.name(of: event.memberID))** \(event.kind.verb) \(store.routine.dogName)")
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(event.date.clockText)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Opens the entry to change or delete it")
    }
}
