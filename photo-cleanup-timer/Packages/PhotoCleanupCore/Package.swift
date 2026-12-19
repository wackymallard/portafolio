// swift-tools-version:5.9
import PackageDescription

// The app's logic that doesn't need Photos, StoreKit or SwiftUI lives here,
// so it can be unit-tested on any machine with `swift test`.
let package = Package(
    name: "PhotoCleanupCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "PhotoCleanupCore", targets: ["PhotoCleanupCore"]),
    ],
    targets: [
        .target(name: "PhotoCleanupCore"),
        .testTarget(name: "PhotoCleanupCoreTests", dependencies: ["PhotoCleanupCore"]),
    ]
)
