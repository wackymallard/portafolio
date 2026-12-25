import FitKit
import SwiftUI

struct SpotEditor: View {
    @Environment(HouseholdStore.self) private var store

    private let id: UUID
    private let isNew: Bool
    private let onSave: (Spot) -> Void
    @State private var name: String
    @State private var width: Double?
    @State private var depth: Double?
    @State private var height: Double?
    @State private var skippedOpenings: Set<UUID>

    private let defaultName = "Living room wall"

    /// - Parameter spot: nil to add a new one.
    init(_ spot: Spot? = nil, onSave: @escaping (Spot) -> Void = { _ in }) {
        id = spot?.id ?? UUID()
        isNew = spot == nil
        self.onSave = onSave
        _name = State(initialValue: spot?.name ?? "")
        _width = State(initialValue: spot?.width)
        _depth = State(initialValue: spot?.depth)
        _height = State(initialValue: spot?.height)
        _skippedOpenings = State(initialValue: spot?.skippedOpenings ?? [])
    }

    var body: some View {
        EditorSheet(
            title: isNew ? "New Spot" : "Edit Spot", lengths: ["Width", "Depth", "Height"],
            canSave: width != nil, save: save
        ) {
            Section {
                TextField("Name", text: $name, prompt: Text(defaultName))
                    .accessibilityLabel("Name")
                    .textInputAutocapitalization(.sentences)
            }

            Section {
                LengthField("Width", length: $width)
                LengthField("Depth", prompt: "No limit", length: $depth)
                LengthField("Height", prompt: "No limit", length: $height)
            } header: {
                Text("Space you have")
            } footer: {
                Text("Depth is how far it can stick out from the wall. For tall furniture, use the ceiling height.")
            }

            if !store.household.openings.isEmpty {
                Section {
                    ForEach(store.household.openings) { opening in
                        Toggle(opening.name, isOn: passes(opening.id))
                    }
                } header: {
                    Text("On the way there")
                } footer: {
                    Text("Turn off anything furniture doesn't pass to get to this spot.")
                }
            }
        }
    }

    private func passes(_ opening: UUID) -> Binding<Bool> {
        Binding(
            get: { !skippedOpenings.contains(opening) },
            set: { passes in
                skippedOpenings.remove(opening)
                if !passes { skippedOpenings.insert(opening) }
            }
        )
    }

    private func save() {
        guard let width else { return }
        let spot = Spot(
            id: id, name: name.orIfBlank(defaultName), width: width, depth: depth, height: height,
            skippedOpenings: skippedOpenings
        )
        store.update { $0.save(spot) }
        onSave(spot)
    }
}
