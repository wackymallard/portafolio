import FitKit
import SwiftUI

struct PieceListView: View {
    @Environment(HouseholdStore.self) private var store
    @State private var path: [UUID] = []
    @State private var isAddingPiece = false
    @State private var isAddingDoor = false

    private var household: Household { store.household }

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if household.pieces.isEmpty {
                    empty
                } else {
                    list
                }
            }
            .navigationTitle("FitCheck")
            .navigationDestination(for: UUID.self) { PieceDetailView(id: $0) }
            .toolbar {
                Button("Check furniture", systemImage: "plus") { isAddingPiece = true }
            }
        }
        .sheet(isPresented: $isAddingPiece) {
            // Straight to the answer.
            PieceEditor { path = [$0.id] }
        }
        .sheet(isPresented: $isAddingDoor) {
            OpeningEditor()
        }
    }

    private var list: some View {
        List {
            ForEach(household.pieces.reversed()) { piece in
                NavigationLink(value: piece.id) {
                    PieceRow(piece: piece, spot: household.spot(for: piece), report: household.report(for: piece))
                }
                .swipeActions {
                    Button("Delete", systemImage: "trash", role: .destructive) {
                        store.update { $0.removePiece(piece.id) }
                    }
                }
            }
        }
    }

    private var empty: some View {
        ScrollView {
            VStack(spacing: 20) {
                DoorwayPlan(fit: .example, color: Fit.fits.color)
                    .frame(height: 220)
                    .clipShape(.rect(cornerRadius: 20))
                    .accessibilityHidden(true)

                VStack(spacing: 8) {
                    Text("Will it fit?")
                        .font(.title.bold())
                    Text(household.openings.isEmpty
                        ? "Measure your front door once. Then check any sofa, bed or fridge before you buy it."
                        : "Your home is measured. Now type in the size of something you'd like to buy, or paste it from the store's page.")
                        .foregroundStyle(.secondary)
                }
                .multilineTextAlignment(.center)

                Button {
                    if household.openings.isEmpty { isAddingDoor = true } else { isAddingPiece = true }
                } label: {
                    Text(household.openings.isEmpty ? "Add your front door" : "Check furniture")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
            .padding(20)
        }
        .background(Color(.systemGroupedBackground))
    }
}

private struct PieceRow: View {
    let piece: Piece
    let spot: Spot?
    let report: Report

    @Environment(\.lengthUnit) private var unit

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: piece.kind.symbol)
                .font(.title3)
                .foregroundStyle(.secondary)
                .frame(width: 32)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(piece.name)
                    .font(.headline)
                    .foregroundStyle(Color.primary)
                Text(unit.text(piece.size))
                if let spot {
                    Text(spot.name)
                }
                if let fit = report.fit, let headline = Wording(unit: unit).headline(report) {
                    // A Label would line its icon up with the list's margins and leave a gap.
                    HStack(spacing: 5) {
                        Image(systemName: fit.symbol)
                            .accessibilityHidden(true)
                        Text(headline)
                    }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(fit.color)
                    .padding(.top, 2)
                } else {
                    Text("Nothing to check against yet")
                        .padding(.top, 2)
                }
            }
            .font(.subheadline)
            .foregroundStyle(.secondary)
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}
