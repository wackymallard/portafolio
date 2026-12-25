// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "MaintenanceKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "MaintenanceKit", targets: ["MaintenanceKit"])
    ],
    targets: [
        .target(name: "MaintenanceKit"),
        .testTarget(name: "MaintenanceKitTests", dependencies: ["MaintenanceKit"]),
    ]
)
