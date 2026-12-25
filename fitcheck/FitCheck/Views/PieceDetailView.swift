import FitKit
import SwiftUI

/// The answer for one piece, and how it was reached.
struct PieceDetailView: View {
    private enum Sheet: Identifiable {
        case edit(Piece), opening
        var id: Bool { if case .opening = self { true } else { false } }
    }

    let id: UUID

    @Environment(HouseholdStore.self) private var store
    @Environment(\.lengthUnit) private var unit
    @Environment(\.dismiss) private var dismiss
    @State private var sheet: Sheet?
    @State private var isConfirmingDelete = false

    var body: some View {
        // Empty for the moment between deleting it and leaving the screen.
        if let piece = store.household.pieces.first(where: { $0.id == id }) {
            content(piece, report: store.household.report(for: piece))
        }
    }

    private func content(_ piece: Piece, report: Report) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                VerdictCard(piece: piece, report: report)

                if !piece.isFlatPack {
                    heading("Getting it in")
                    ForEach(report.checks.filter { $0.id != .spot }) { CheckCard(check: $0, piece: piece) }
                    if let height = report.uncheckedStandUpHeight {
                        note(Wording(unit: unit).standUpNote(height), symbol: "arrow.up.to.line")
                    }
                    if store.household.openings.isEmpty {
                        missing("No doorways measured yet.", button: "Add a doorway") { sheet = .opening }
                    }
                }

                heading("Where it goes")
                ForEach(report.checks.filter { $0.id == .spot }) { CheckCard(check: $0, piece: piece) }
                if !report.checksSpot {
                    missing("No spot chosen yet.", button: "Choose a spot") { sheet = .edit(piece) }
                }
                if piece.isFlatPack {
                    note("It's flat-pack, so doorways aren't checked. Look up the size of the boxes if your way in is narrow.", symbol: "shippingbox")
                }

                Text("Stairs and elevators aren't checked. Measure those yourself.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding(.top, 4)
            }
            .padding(16)
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle(piece.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Delete", systemImage: "trash") { isConfirmingDelete = true }
                    .confirmationDialog("Delete \(piece.name)?", isPresented: $isConfirmingDelete, titleVisibility: .visible) {
                        Button("Delete", role: .destructive) {
                            dismiss()
                            store.update { $0.removePiece(id) }
                        }
                    }
                Button("Edit") { sheet = .edit(piece) }
            }
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .edit(let piece): PieceEditor(piece)
            case .opening: OpeningEditor()
            }
        }
    }

    private func heading(_ text: String) -> some View {
        Text(text)
            .font(.title3.bold())
            .padding(.top, 10)
            .accessibilityAddTraits(.isHeader)
    }

    private func note(_ text: String, symbol: String) -> some View {
        Label(text, systemImage: symbol)
            .font(.subheadline)
            .card()
    }

    private func missing(_ text: String, button: String, action: @escaping () -> Void) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(text)
                .foregroundStyle(.secondary)
            Button(button, action: action)
                .buttonStyle(.bordered)
        }
        .card()
    }
}

private struct VerdictCard: View {
    let piece: Piece
    let report: Report

    @Environment(\.lengthUnit) private var unit

    var body: some View {
        let wording = Wording(unit: unit)
        VStack(alignment: .leading, spacing: 10) {
            if let fit = report.fit, let headline = wording.headline(report), let check = report.deciding {
                Label(headline, systemImage: fit.symbol)
                    .font(.largeTitle.bold())
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("verdict")
                Text(wording.reason(check))
                    .font(.title3)
            } else {
                Text("Nothing to check against yet")
                    .font(.title2.bold())
                Text("Add a doorway or choose a spot to get an answer.")
            }
            Text("\(piece.kind.name), \(unit.text(piece.size))")
                .font(.subheadline)
                .opacity(0.9)
        }
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(report.fit?.fill ?? Color(.unknownFill), in: .rect(cornerRadius: 24))
    }
}

private struct CheckCard: View {
    let check: Check
    let piece: Piece

    @Environment(\.lengthUnit) private var unit

    var body: some View {
        let wording = Wording(unit: unit)
        VStack(alignment: .leading, spacing: 12) {
            ViewThatFits(in: .horizontal) {
                HStack {
                    title
                    Spacer()
                    badge(wording)
                }
                VStack(alignment: .leading, spacing: 4) {
                    title
                    badge(wording)
                }
            }
            plan
                .frame(height: 190)
                .clipShape(.rect(cornerRadius: 14))
                .accessibilityHidden(true)
            Text(wording.detail(check, for: piece))
                .font(.subheadline)
        }
        .card()
        .accessibilityElement(children: .combine)
    }

    private var title: some View {
        Label {
            Text(check.id == .standUp ? "Standing it up" : check.place)
        } icon: {
            Image(systemName: check.fit.symbol)
                .foregroundStyle(check.fit.color)
        }
        .font(.headline)
    }

    private func badge(_ wording: Wording) -> some View {
        Text(wording.badge(check))
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(check.fit.color)
    }

    @ViewBuilder private var plan: some View {
        switch check.result {
        case .doorway(let fit): DoorwayPlan(fit: fit, color: check.fit.color, unit: unit)
        case .turn(let fit):
            if let standUp = fit.standUp, standUp.room < fit.hallRoom {
                StandUpPlan(fit: standUp, color: check.fit.color, unit: unit)
            } else {
                TurnPlan(fit: fit, color: check.fit.color, unit: unit)
            }
        case .standUp(let fit): StandUpPlan(fit: fit, color: check.fit.color, unit: unit)
        case .spot(let fit): SpotPlan(fit: fit, color: check.fit.color, unit: unit)
        }
    }
}

extension View {
    fileprivate func card() -> some View {
        frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20))
    }
}
