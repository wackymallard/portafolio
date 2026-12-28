// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SlotKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "SlotKit", targets: ["SlotKit"])
    ],
    targets: [
        .target(name: "SlotKit"),
        .testTarget(name: "SlotKitTests", dependencies: ["SlotKit"]),
    ]
)
