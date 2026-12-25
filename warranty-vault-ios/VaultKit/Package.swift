// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "VaultKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "VaultKit", targets: ["VaultKit"])
    ],
    targets: [
        .target(name: "VaultKit"),
        .testTarget(name: "VaultKitTests", dependencies: ["VaultKit"]),
    ]
)
