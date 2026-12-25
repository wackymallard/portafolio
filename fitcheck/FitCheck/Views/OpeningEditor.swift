import FitKit
import SwiftUI

struct OpeningEditor: View {
    private enum Kind: Hashable { case doorway, turn }

    @Environment(HouseholdStore.self) private var store

    private let id: UUID
    private let isNew: Bool
    @State private var kind = Kind.doorway
    @State private var name = ""
    @State private var width: Double?
    @State private var height: Double?
    @State private var before: Double?
    @State private var after: Double?

    /// - Parameter opening: nil to add a new one.
    init(_ opening: Opening? = nil) {
        id = opening?.id ?? UUID()
        isNew = opening == nil
        _name = State(initialValue: opening?.name ?? "")
        switch opening?.shape {
        case .doorway(let width, let height):
            _width = State(initialValue: width)
            _height = State(initialValue: height)
        case .turn(let before, let after, let ceiling):
            _kind = State(initialValue: .turn)
            _before = State(initialValue: before)
            _after = State(initialValue: after)
            _height = State(initialValue: ceiling)
        case nil:
            break
        }
    }

    var body: some View {
        EditorSheet(
            title: isNew ? "New Opening" : "Edit Opening",
            lengths: kind == .doorway ? ["Width", "Height"] : ["Width before", "Width after", "Ceiling height"],
            canSave: shape != nil, save: save
        ) {
            Section {
                Picker("Type", selection: $kind) {
                    Text("Doorway").tag(Kind.doorway)
                    Text("Hallway turn").tag(Kind.turn)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }

            Section {
                TextField("Name", text: $name, prompt: Text(defaultName))
                    .accessibilityLabel("Name")
                    .textInputAutocapitalization(.sentences)
            }

            switch kind {
            case .doorway:
                Section {
                    LengthField("Width", length: $width)
                    LengthField("Height", length: $height)
                } header: {
                    Text("Size")
                } footer: {
                    Text("Open the door as far as it goes and measure the narrowest gap, from the frame to the door itself. Use this for gates and narrow hallways too.")
                }
            case .turn:
                Section {
                    TurnPlan(before: 1000, after: 1000, beforeLabel: "Before", afterLabel: "After")
                        .frame(height: 170)
                        .listRowInsets(EdgeInsets())
                        .accessibilityHidden(true)
                    LengthField("Width before", length: $before)
                    LengthField("Width after", length: $after)
                    LengthField("Ceiling height", length: $height)
                } header: {
                    Text("Size")
                } footer: {
                    Text("If the hallway turns straight into a room, use the width of that doorway for the width after.")
                }
            }
        }
    }

    private var defaultName: String {
        switch kind {
        case .doorway:
            store.household.openings.contains { $0.id != id } ? "Doorway" : "Front door"
        case .turn:
            "Hallway turn"
        }
    }

    private var shape: Opening.Shape? {
        guard let height else { return nil }
        switch kind {
        case .doorway:
            guard let width else { return nil }
            return .doorway(width: width, height: height)
        case .turn:
            guard let before, let after else { return nil }
            return .turn(before: before, after: after, ceiling: height)
        }
    }

    private func save() {
        guard let shape else { return }
        store.update { $0.save(Opening(id: id, name: name.orIfBlank(defaultName), shape: shape)) }
    }
}
