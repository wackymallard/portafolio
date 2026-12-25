#if DEBUG
import FitKit
import Foundation

/// A made-up home for screenshots and previews.
extension Household {
    static var demo: Household {
        func inches(_ value: Double) -> Double { value * LengthUnit.inches.millimeters }
        func size(_ width: Double, _ depth: Double, _ height: Double) -> Dimensions {
            Dimensions(width: inches(width), depth: inches(depth), height: inches(height))
        }

        let frontDoor = Opening(name: "Front door", shape: .doorway(width: inches(36), height: inches(80)))
        let hallway = Opening(
            name: "Hallway turn", shape: .turn(before: inches(42), after: inches(42), ceiling: inches(96))
        )
        let bedroomDoor = Opening(name: "Bedroom door", shape: .doorway(width: inches(30), height: inches(80)))

        let livingRoom = Spot(
            name: "Living room wall", width: inches(96), depth: inches(42), skippedOpenings: [bedroomDoor.id]
        )
        let kitchen = Spot(
            name: "Fridge nook", width: inches(36.5), depth: inches(34), height: inches(72),
            skippedOpenings: [bedroomDoor.id]
        )
        let bedroom = Spot(
            name: "Bedroom corner", width: inches(48), depth: inches(30), height: inches(95),
            skippedOpenings: [hallway.id]
        )

        return Household(
            openings: [frontDoor, hallway, bedroomDoor],
            spots: [livingRoom, kitchen, bedroom],
            pieces: [
                Piece(name: "Velvet sofa", kind: .sofa, size: size(84, 38, 34), spotID: livingRoom.id),
                Piece(name: "Extra-long sofa", kind: .sofa, size: size(94, 40, 33.5), spotID: livingRoom.id),
                Piece(
                    name: "French door fridge", kind: .fridge, size: size(35.75, 33, 70),
                    staysUpright: true, spotID: kitchen.id
                ),
                Piece(name: "Oak wardrobe", kind: .cabinet, size: size(40, 24, 93), spotID: bedroom.id),
                Piece(name: "Reading chair", kind: .chair, size: size(31, 33, 32), spotID: bedroom.id),
            ]
        )
    }
}
#endif
