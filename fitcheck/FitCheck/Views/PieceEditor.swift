import FitKit
import SwiftUI

struct PieceEditor: View {
    @Environment(HouseholdStore.self) private var store
    @Environment(\.lengthUnit) private var unit

    private let id: UUID
    private let isNew: Bool
    private let onSave: (Piece) -> Void
    @State private var kind: Piece.Kind
    @State private var name: String
    @State private var width: Double?
    @State private var depth: Double?
    @State private var height: Double?
    @State private var removableLegs: Double?
    @State private var diagonalDepth: Double?
    @State private var staysUpright: Bool
    @State private var isFlatPack: Bool
    @State private var spotID: UUID?

    @State private var pasteFailed = false
    @State private var isAddingSpot = false

    /// - Parameter piece: nil to add a new one.
    init(_ piece: Piece? = nil, onSave: @escaping (Piece) -> Void = { _ in }) {
        id = piece?.id ?? UUID()
        isNew = piece == nil
        self.onSave = onSave
        _kind = State(initialValue: piece?.kind ?? .sofa)
        _name = State(initialValue: piece?.name ?? "")
        _width = State(initialValue: piece?.size.width)
        _depth = State(initialValue: piece?.size.depth)
        _height = State(initialValue: piece?.size.height)
        _removableLegs = State(initialValue: piece?.removableLegs)
        _diagonalDepth = State(initialValue: piece?.diagonalDepth)
        _staysUpright = State(initialValue: piece?.staysUpright ?? false)
        _isFlatPack = State(initialValue: piece?.isFlatPack ?? false)
        _spotID = State(initialValue: piece?.spotID)
    }

    var body: some View {
        EditorSheet(
            title: isNew ? "Check Furniture" : "Edit Furniture", lengths: ["Width", "Depth", "Height"],
            canSave: piece != nil, save: save
        ) {
            Section {
                KindPicker(kind: $kind)
                TextField("Name", text: $name, prompt: Text(kind.name))
                    .accessibilityLabel("Name")
                    .textInputAutocapitalization(.sentences)
            }
            .onChange(of: kind) { staysUpright = kind.usuallyStaysUpright }

            Section {
                LengthField("Width", length: $width)
                LengthField("Depth", length: $depth)
                LengthField("Height", length: $height)
                HStack {
                    Text(pasteFailed ? "No size in what you pasted" : "Copied it from a store?")
                        .foregroundStyle(pasteFailed ? Color(.wontFit) : .secondary)
                    Spacer()
                    PasteButton(payloadType: String.self) { paste($0) }
                        .buttonBorderShape(.capsule)
                }
                .font(.subheadline)
            } header: {
                Text("Size")
            } footer: {
                Text("Copy the size from the store's page, like 84\" W × 38\" D × 34\" H, and paste it here.")
            }

            Section("Where it goes") {
                Picker("Spot", selection: $spotID) {
                    Text("Not sure yet").tag(UUID?.none)
                    ForEach(store.household.spots) { spot in
                        Text(spot.name).tag(UUID?.some(spot.id))
                    }
                }
                Button("Add a spot", systemImage: "plus") { isAddingSpot = true }
            }

            Section {
                Toggle("Flat-pack", isOn: $isFlatPack)
                if !isFlatPack {
                    Toggle("Has to stay upright", isOn: $staysUpright)
                    LengthField("Legs that come off", prompt: "None", length: $removableLegs)
                    if kind.hasDiagonalDepth {
                        LengthField("Diagonal depth", prompt: "Optional", length: $diagonalDepth)
                    }
                }
            } header: {
                Text("Getting it in")
            } footer: {
                if isFlatPack {
                    Text("It comes in boxes and gets built in the room, so doorways aren't checked.")
                } else if kind.hasDiagonalDepth {
                    Text("Many stores list a diagonal depth. Tipped back that far, it can get through a narrower door.")
                }
            }
        }
        .sheet(isPresented: $isAddingSpot) {
            SpotEditor { spotID = $0.id }
        }
    }

    /// Nil until the sizes make sense.
    private var piece: Piece? {
        guard let width, let depth, let height, (removableLegs ?? 0) < height else { return nil }
        return Piece(
            id: id, name: name.orIfBlank(kind.name), kind: kind,
            size: Dimensions(width: width, depth: depth, height: height),
            removableLegs: removableLegs, diagonalDepth: diagonalDepth,
            staysUpright: staysUpright, isFlatPack: isFlatPack, spotID: spotID
        )
    }

    private func paste(_ texts: [String]) {
        guard let sides = SizeParser.sides(in: texts.joined(separator: "\n"), unit: unit) else {
            pasteFailed = true
            return
        }
        pasteFailed = false
        // Replace all three, so nothing from another piece stays behind.
        width = sides.width
        depth = sides.depth
        height = sides.height
    }

    private func save() {
        guard let piece else { return }
        store.update { $0.save(piece) }
        onSave(piece)
    }
}

private struct KindPicker: View {
    @Binding var kind: Piece.Kind

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 58), spacing: 4)], spacing: 8) {
            ForEach(Piece.Kind.allCases, id: \.self) { option in
                let isSelected = option == kind
                Button {
                    kind = option
                } label: {
                    VStack(spacing: 5) {
                        Image(systemName: option.symbol)
                            .font(.title3)
                            .frame(height: 26)
                            .accessibilityHidden(true)
                        Text(option.name)
                            .font(.caption2.weight(.medium))
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 8)
                    .foregroundStyle(isSelected ? Color.accentColor : .secondary)
                    .background(isSelected ? Color.accentColor.opacity(0.14) : .clear, in: .rect(cornerRadius: 12))
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            }
        }
        .padding(.vertical, 4)
    }
}
