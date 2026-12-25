import FitKit
import SwiftUI

extension Fit {
    /// For text and lines on a plain background.
    var color: Color {
        switch self {
        case .fits: Color(.fits)
        case .tight: Color(.tight)
        case .wontFit: Color(.wontFit)
        }
    }

    /// Dark enough for white text on top.
    var fill: Color {
        switch self {
        case .fits: Color(.fitsFill)
        case .tight: Color(.tightFill)
        case .wontFit: Color(.wontFitFill)
        }
    }

    var symbol: String {
        switch self {
        case .fits: "checkmark.circle.fill"
        case .tight: "exclamationmark.triangle.fill"
        case .wontFit: "xmark.circle.fill"
        }
    }
}

extension Piece.Kind {
    var name: String {
        switch self {
        case .sofa: "Sofa"
        case .chair: "Chair"
        case .bed: "Bed"
        case .table: "Table"
        case .dresser: "Dresser"
        case .shelf: "Shelf"
        case .fridge: "Fridge"
        case .washer: "Washer"
        case .tv: "TV"
        case .other: "Other"
        }
    }

    var symbol: String {
        switch self {
        case .sofa: "sofa.fill"
        case .chair: "chair.lounge.fill"
        case .bed: "bed.double.fill"
        case .table: "table.furniture.fill"
        case .dresser: "cabinet.fill"
        case .shelf: "books.vertical.fill"
        case .fridge: "refrigerator.fill"
        case .washer: "washer.fill"
        case .tv: "tv.fill"
        case .other: "shippingbox.fill"
        }
    }
}

extension Opening {
    var symbol: String {
        switch shape {
        case .doorway: "door.left.hand.open"
        case .turn: "arrow.turn.up.right"
        }
    }

    func summary(in unit: LengthUnit) -> String {
        switch shape {
        case .doorway(let width, let height):
            "\(unit.number(width)) wide × \(unit.text(height)) high"
        case .turn(let before, let after, let ceiling):
            "\(unit.number(before)) into \(unit.number(after)), \(unit.text(ceiling)) ceiling"
        }
    }
}

extension Spot {
    func summary(in unit: LengthUnit) -> String {
        var parts = ["\(unit.text(width)) wide"]
        if let depth { parts.append("\(unit.text(depth)) deep") }
        if let height { parts.append("\(unit.text(height)) high") }
        return parts.joined(separator: ", ")
    }
}

extension LengthUnit {
    /// What people measure with where the phone is set up.
    static var forRegion: LengthUnit {
        Locale.current.measurementSystem == .us ? .inches : .centimeters
    }
}

extension EnvironmentValues {
    var lengthUnit: LengthUnit {
        get { self[LengthUnitKey.self] }
        set { self[LengthUnitKey.self] = newValue }
    }
}

private struct LengthUnitKey: EnvironmentKey {
    static let defaultValue = LengthUnit.inches
}
