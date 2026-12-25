import FitKit
import SwiftUI

struct HomeView: View {
    private enum Sheet: Identifiable {
        case opening(Opening?)
        case spot(Spot?)

        var id: UUID? {
            switch self {
            case .opening(let opening): opening?.id
            case .spot(let spot): spot?.id
            }
        }
    }

    @Binding var unit: LengthUnit

    @Environment(HouseholdStore.self) private var store
    @State private var sheet: Sheet?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(store.household.openings) { opening in
                        row(opening.name, opening.summary(in: unit), symbol: opening.symbol) {
                            sheet = .opening(opening)
                        }
                    }
                    .onDelete { offsets in
                        let ids = offsets.map { store.household.openings[$0].id }
                        store.update { household in ids.forEach { household.removeOpening($0) } }
                    }
                    Button("Add a doorway or turn", systemImage: "plus") { sheet = .opening(nil) }
                } header: {
                    Text("Ways in")
                } footer: {
                    Text("Everything furniture has to get through, like the front door, a tight hallway turn and the bedroom door.")
                }

                Section {
                    ForEach(store.household.spots) { spot in
                        row(spot.name, spot.summary(in: unit), symbol: "ruler") { sheet = .spot(spot) }
                    }
                    .onDelete { offsets in
                        let ids = offsets.map { store.household.spots[$0].id }
                        store.update { household in ids.forEach { household.removeSpot($0) } }
                    }
                    Button("Add a spot", systemImage: "plus") { sheet = .spot(nil) }
                } header: {
                    Text("Spots")
                } footer: {
                    Text("Places where furniture could go, like a wall or a nook.")
                }

                Section("Units") {
                    Picker("Units", selection: $unit) {
                        Text("Inches").tag(LengthUnit.inches)
                        Text("Centimeters").tag(LengthUnit.centimeters)
                    }
                    .pickerStyle(.segmented)
                }
            }
            .navigationTitle("My Home")
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .opening(let opening): OpeningEditor(opening)
            case .spot(let spot): SpotEditor(spot)
            }
        }
    }

    private func row(
        _ name: String, _ summary: String, symbol: String, edit: @escaping () -> Void
    ) -> some View {
        Button(action: edit) {
            HStack(spacing: 14) {
                Image(systemName: symbol)
                    .font(.title3)
                    .foregroundStyle(.tint)
                    .frame(width: 28)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(name)
                        .foregroundStyle(Color.primary)
                    Text(summary)
                        .font(.subheadline)
                        .foregroundStyle(Color.secondary)
                }
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Edits this")
    }
}
