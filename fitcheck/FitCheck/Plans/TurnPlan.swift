import FitKit
import SwiftUI

/// The hallway turn seen from above.
struct TurnPlan: View {
    let before: Double
    let after: Double
    let beforeLabel: String
    let afterLabel: String
    var fit: TurnFit?
    var color = Color.accentColor

    var body: some View {
        Canvas { context, size in
            // The outside corner sits at 0,0. The piece comes from the right and leaves upwards.
            let (reachX, reachY) = reach
            let width = max(reachX * 1.3, after * 1.6)
            let height = max(reachY * 1.3, before * 1.6)
            let world = CGRect(x: -width * 0.06, y: -height * 0.06, width: width * 1.12, height: height * 1.12)
            let scale = PlanScale(world, in: size)
            let (right, top) = (scale.right, scale.top)

            context.fillAll(size, with: GraphicsContext.wall)
            let hallway = Path { path in
                path.addLines([
                    scale.point(right + before, 0), scale.point(0, 0), scale.point(0, top + after),
                    scale.point(after, top + after), scale.point(after, before),
                    scale.point(right + before, before),
                ])
                path.closeSubpath()
            }
            context.fill(hallway, with: .color(GraphicsContext.floor))
            if !corners.isEmpty { context.piece(scale.polygon(corners), color: color) }
            context.stroke(
                hallway, with: .color(GraphicsContext.ink), style: StrokeStyle(lineWidth: 3, lineJoin: .miter)
            )

            // Past the end of the piece, so the labels stay readable.
            let x = max(after + (right - after) * 0.72, (reachX + right) / 2)
            context.measure(scale.point(x, 0), scale.point(x, before), beforeLabel)
            let y = max(before + (top - before) * 0.8, (reachY + top) / 2)
            context.measure(scale.point(0, y), scale.point(after, y), afterLabel)
            context.caption("From above", in: size)
        }
    }

    /// The piece where the turn is tightest.
    private var corners: [(Double, Double)] {
        guard let fit else { return [] }
        guard let angle = fit.angle else {
            // It slides around, so show it square in the corner, whichever way it goes in.
            let isAlong = min(before - fit.thickness, after - fit.length)
                >= min(before - fit.length, after - fit.thickness)
            let (x, y) = isAlong ? (fit.length, fit.thickness) : (fit.thickness, fit.length)
            return [(0, 0), (x, 0), (x, y), (0, y)]
        }
        let (s, c) = (sin(angle), cos(angle))
        let (x, y) = (fit.length * c, fit.length * s)
        return [(x, 0), (0, y), (fit.thickness * s, y + fit.thickness * c), (x + fit.thickness * s, fit.thickness * c)]
    }

    private var reach: (Double, Double) {
        (corners.map { $0.0 }.max() ?? 0, corners.map { $0.1 }.max() ?? 0)
    }
}

extension TurnPlan {
    init(fit: TurnFit, color: Color, unit: LengthUnit) {
        self.init(
            before: fit.before, after: fit.after,
            beforeLabel: unit.text(fit.before), afterLabel: unit.text(fit.after),
            fit: fit, color: color
        )
    }
}
