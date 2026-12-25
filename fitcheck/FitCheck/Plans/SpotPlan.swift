import FitKit
import SwiftUI

/// The piece in its spot, from the front or from above, whichever shows the tightest side.
struct SpotPlan: View {
    let fit: SpotFit
    let color: Color
    let unit: LengthUnit

    var body: some View {
        if fit.tightest == .depth {
            above
        } else {
            front
        }
    }

    private var front: some View {
        Canvas { context, size in
            let width = max(fit.spotWidth, fit.size.width)
            let limit = fit.spotHeight ?? fit.size.height * 1.5
            let height = max(limit, fit.size.height)
            let world = CGRect(x: -width * 0.08, y: -height * 0.24, width: width * 1.16, height: height * 1.34)
            let scale = PlanScale(world, in: size)
            let left = (fit.spotWidth - fit.size.width) / 2

            context.fillAll(size, with: GraphicsContext.wall)
            context.fill(
                Path(scale.rect(scale.visible.minX, scale.visible.minY, scale.visible.width, -scale.visible.minY)),
                with: .color(GraphicsContext.floor)
            )
            context.limit(outline(
                scale, from: (0, 0), to: (fit.spotWidth, limit), isOpen: fit.spotHeight == nil
            ))
            context.piece(
                Path(roundedRect: scale.rect(left, 0, fit.size.width, fit.size.height), cornerRadius: 4),
                color: color
            )
            context.line(scale.point(scale.visible.minX, 0), scale.point(scale.visible.maxX, 0))

            if fit.tightest == .height, let spotHeight = fit.spotHeight {
                let x = max(fit.spotWidth, fit.spotWidth - left) + (scale.visible.maxX - fit.spotWidth) * 0.5
                context.measure(scale.point(x, 0), scale.point(x, spotHeight), unit.text(spotHeight))
                let middle = fit.spotWidth / 2
                context.measure(
                    scale.point(middle, 0), scale.point(middle, fit.size.height),
                    unit.text(fit.size.height), color: color
                )
            } else {
                let y = scale.visible.minY / 2
                context.measure(scale.point(0, y), scale.point(fit.spotWidth, y), unit.text(fit.spotWidth))
                context.measure(
                    scale.point(left, fit.size.height / 2), scale.point(left + fit.size.width, fit.size.height / 2),
                    unit.text(fit.size.width), color: color
                )
            }
        }
    }

    /// The wall is at the top and depth goes down.
    private var above: some View {
        Canvas { context, size in
            let width = max(fit.spotWidth, fit.size.width)
            let limit = fit.spotDepth ?? fit.size.depth
            let depth = max(limit, fit.size.depth)
            let world = CGRect(x: -width * 0.1, y: -depth * 1.12, width: width * 1.32, height: depth * 1.3)
            let scale = PlanScale(world, in: size)
            let left = (fit.spotWidth - fit.size.width) / 2

            context.fillAll(size, with: GraphicsContext.floor)
            context.fill(
                Path(scale.rect(scale.visible.minX, 0, scale.visible.width, scale.visible.maxY)),
                with: .color(GraphicsContext.wall)
            )
            context.limit(outline(scale, from: (0, 0), to: (fit.spotWidth, -limit), isOpen: false))
            context.piece(
                Path(roundedRect: scale.rect(left, -fit.size.depth, fit.size.width, fit.size.depth), cornerRadius: 4),
                color: color
            )
            context.line(scale.point(scale.visible.minX, 0), scale.point(scale.visible.maxX, 0), width: 3)

            let x = width + width * 0.11 + max(0, -left)
            context.measure(scale.point(x, 0), scale.point(x, -limit), unit.text(limit))
            let middle = fit.spotWidth / 2
            context.measure(
                scale.point(middle, 0), scale.point(middle, -fit.size.depth),
                unit.text(fit.size.depth), color: color
            )
        }
    }

    private func outline(
        _ scale: PlanScale, from: (Double, Double), to: (Double, Double), isOpen: Bool
    ) -> Path {
        Path { path in
            path.addLines([scale.point(from.0, from.1), scale.point(from.0, to.1)])
            if isOpen {
                path.move(to: scale.point(to.0, to.1))
            } else {
                path.addLine(to: scale.point(to.0, to.1))
            }
            path.addLine(to: scale.point(to.0, from.1))
        }
    }
}
