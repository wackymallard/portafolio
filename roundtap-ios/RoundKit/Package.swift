// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "RoundKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "RoundKit", targets: ["RoundKit"])
    ],
    targets: [
        .target(name: "RoundKit"),
        .testTarget(name: "RoundKitTests", dependencies: ["RoundKit"]),
    ]
)
