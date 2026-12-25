import SwiftUI

/// Maps a plan in millimetres, with y going up, onto a canvas.
struct PlanScale {
    /// The edges of what ends up on screen, in the plan's own measurements.
    let left, right, bottom, top: Double
    private let scale: Double

    /// Fits `world` into the canvas and centres it.
    init(_ world: CGRect, in size: CGSize) {
        let scale = Double(min(size.width / world.width, size.height / world.height))
        let halfWidth = Double(size.width) / scale / 2
        let halfHeight = Double(size.height) / scale / 2
        left = Double(world.midX) - halfWidth
        right = Double(world.midX) + halfWidth
        bottom = Double(world.midY) - halfHeight
        top = Double(world.midY) + halfHeight
        self.scale = scale
    }

    func point(_ x: Double, _ y: Double) -> CGPoint {
        CGPoint(x: (x - left) * scale, y: (top - y) * scale)
    }

    func rect(_ x: Double, _ y: Double, _ width: Double, _ height: Double) -> CGRect {
        CGRect(origin: point(x, y + height), size: CGSize(width: width * scale, height: height * scale))
    }

    func polygon(_ corners: [(Double, Double)]) -> Path {
        Path { path in
            path.addLines(corners.map { point($0.0, $0.1) })
            path.closeSubpath()
        }
    }
}

extension GraphicsContext {
    static let wall = Color(.planWall)
    static let floor = Color(.planFloor)
    static let ink = Color(.planInk)

    func fillAll(_ size: CGSize, with color: Color) {
        fill(Path(CGRect(origin: .zero, size: size)), with: .color(color))
    }

    func line(_ from: CGPoint, _ to: CGPoint, width: Double = 2) {
        stroke(Path { $0.addLines([from, to]) }, with: .color(Self.ink), lineWidth: width)
    }

    func piece(_ path: Path, color: Color) {
        fill(path, with: .color(color.opacity(0.28)))
        stroke(path, with: .color(color), style: StrokeStyle(lineWidth: 2.5, lineJoin: .round))
    }

    func limit(_ path: Path) {
        stroke(path, with: .color(Self.ink), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
    }

    /// Says which way the plan is seen, in the top corner on the right.
    func caption(_ text: String, in size: CGSize) {
        draw(
            Text(text).font(.system(size: 12, weight: .medium)).foregroundStyle(Self.ink),
            at: CGPoint(x: size.width - 12, y: 10), anchor: .topTrailing
        )
    }

    /// A measuring line with a tick at each end and the length in the middle.
    func measure(_ from: CGPoint, _ to: CGPoint, _ text: String, color: Color = GraphicsContext.ink) {
        let isVertical = abs(to.y - from.y) > abs(to.x - from.x)
        let tick = isVertical ? CGSize(width: 5, height: 0) : CGSize(width: 0, height: 5)
        let path = Path { path in
            path.addLines([from, to])
            for end in [from, to] {
                path.move(to: CGPoint(x: end.x - tick.width, y: end.y - tick.height))
                path.addLine(to: CGPoint(x: end.x + tick.width, y: end.y + tick.height))
            }
        }
        stroke(path, with: .color(color), lineWidth: 1.5)

        let label = resolve(
            Text(text).font(.system(size: 13, weight: .semibold, design: .rounded)).foregroundStyle(color)
        )
        let size = label.measure(in: CGSize(width: 200, height: 40))
        let middle = CGPoint(x: (from.x + to.x) / 2, y: (from.y + to.y) / 2)
        let box = CGRect(
            x: middle.x - size.width / 2 - 5, y: middle.y - size.height / 2 - 1,
            width: size.width + 10, height: size.height + 2
        )
        fill(Path(roundedRect: box, cornerRadius: 5), with: .color(Self.floor))
        draw(label, at: middle)
    }
}
