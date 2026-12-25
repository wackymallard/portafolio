import FitKit
import SwiftUI

/// The doorway seen from the front, with the piece in it.
struct DoorwayPlan: View {
    let fit: DoorwayFit
    let color: Color
    /// Shows the sizes when set.
    var unit: LengthUnit?

    var body: some View {
        Canvas { context, size in
            let (width, height) = (fit.doorWidth, fit.doorHeight)
            let top = max(height, fit.up)
            let world = CGRect(
                x: -width * 0.2, y: -top * 0.17, width: width * 1.4, height: top * 1.27
            )
            let scale = PlanScale(world, in: size)

            context.fillAll(size, with: GraphicsContext.wall)
            let doorway = scale.rect(0, 0, width, height)
            context.fill(Path(doorway), with: .color(GraphicsContext.floor))
            context.fill(
                Path(scale.rect(scale.visible.minX, scale.visible.minY, scale.visible.width, -scale.visible.minY)),
                with: .color(GraphicsContext.floor)
            )
            context.piece(piece(scale), color: color)

            // The frame goes on top so it's clear when a piece runs into it.
            let frame = Path { path in
                path.addLines([
                    scale.point(0, 0), scale.point(0, height),
                    scale.point(width, height), scale.point(width, 0),
                ])
            }
            context.stroke(
                frame, with: .color(GraphicsContext.ink), style: StrokeStyle(lineWidth: 4, lineJoin: .miter)
            )
            context.line(scale.point(scale.visible.minX, 0), scale.point(scale.visible.maxX, 0))

            if let unit { measure(context, scale, unit) }
        }
    }

    private func piece(_ scale: PlanScale) -> Path {
        let left = (fit.doorWidth - fit.across) / 2
        guard fit.pose.isTipped, let corners = fit.tippedCorners else {
            return Path(roundedRect: scale.rect(left, 0, fit.across, fit.up), cornerRadius: 4)
        }
        return scale.polygon(corners.map { (left + $0.x, $0.y) })
    }

    private func measure(_ context: GraphicsContext, _ scale: PlanScale, _ unit: LengthUnit) {
        let isHeightTighter = fit.doorHeight - fit.up < fit.doorWidth - fit.across
        let left = (fit.doorWidth - fit.across) / 2
        if isHeightTighter {
            let x = fit.doorWidth + max(0, -left) + fit.doorWidth * 0.25
            context.measure(scale.point(x, 0), scale.point(x, fit.doorHeight), unit.text(fit.doorHeight))
            context.measure(
                scale.point(fit.doorWidth / 2, 0), scale.point(fit.doorWidth / 2, fit.up),
                unit.text(fit.up), color: color
            )
        } else {
            let y = scale.visible.minY / 2
            context.measure(scale.point(0, y), scale.point(fit.doorWidth, y), unit.text(fit.doorWidth))
            context.measure(
                scale.point(left, fit.up / 2), scale.point(left + fit.across, fit.up / 2),
                unit.text(fit.across), color: color
            )
        }
    }
}

extension DoorwayFit {
    /// For the welcome screen.
    static let example = DoorwayFit(
        size: Dimensions(width: 2130, depth: 960, height: 760), doorWidth: 915, doorHeight: 2030
    )
}
