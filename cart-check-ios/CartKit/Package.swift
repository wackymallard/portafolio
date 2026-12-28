// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "CartKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "CartKit", targets: ["CartKit"])
    ],
    targets: [
        .target(name: "CartKit"),
        .testTarget(name: "CartKitTests", dependencies: ["CartKit"]),
    ]
)
