/// A piece of furniture's outside measurements. Every length in FitKit is in millimetres.
public struct Dimensions: Codable, Hashable, Sendable {
    public var width: Double
    public var depth: Double
    public var height: Double

    public init(width: Double, depth: Double, height: Double) {
        self.width = width
        self.depth = depth
        self.height = height
    }

    public subscript(axis: Axis) -> Double {
        switch axis {
        case .width: width
        case .depth: depth
        case .height: height
        }
    }
}

public enum Axis: CaseIterable, Hashable, Sendable {
    case width, depth, height

    var others: [Axis] { Axis.allCases.filter { $0 != self } }
}

func hypotenuse(_ a: Double, _ b: Double) -> Double {
    (a * a + b * b).squareRoot()
}
