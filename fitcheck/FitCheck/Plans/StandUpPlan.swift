import FitKit
import SwiftUI

/// The piece seen from the side at its highest point on the way up.
struct StandUpPlan: View {
    let fit: StandUpFit
    let color: Color
    let unit: LengthUnit

    var body: some View {
        Canvas { context, size in
            let top = max(fit.ceiling, fit.needed)
            let world = CGRect(x: -top * 0.4, y: -top * 0.08, width: top * 0.8, height: top * 1.16)
            let scale = PlanScale(world, in: size)
            let (left, right) = (scale.visible.minX, scale.visible.maxX)

            context.fillAll(size, with: GraphicsContext.wall)
            context.fill(Path(scale.rect(left, 0, right - left, fit.ceiling)), with: .color(GraphicsContext.floor))

            // Balanced on one bottom corner, with the opposite corner straight above it.
            let (s, c) = (fit.base / fit.needed, fit.height / fit.needed)
            let corners: [(Double, Double)] = [
                (0, 0), (fit.base * c, fit.base * s), (0, fit.needed), (-fit.height * s, fit.height * c),
            ]
            context.piece(scale.polygon(corners), color: color)
            context.line(scale.point(left, 0), scale.point(right, 0))
            context.line(scale.point(left, fit.ceiling), scale.point(right, fit.ceiling), width: 3)

            context.measure(
                scale.point(0, 0), scale.point(0, fit.needed), unit.missing(fit.needed), color: color
            )
            let x = top * 0.45
            context.measure(scale.point(x, 0), scale.point(x, fit.ceiling), unit.text(fit.ceiling))
        }
    }
}
