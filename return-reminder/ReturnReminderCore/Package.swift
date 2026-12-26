// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ReturnReminderCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "ReturnReminderCore", targets: ["ReturnReminderCore"])
    ],
    targets: [
        .target(name: "ReturnReminderCore"),
        .testTarget(name: "ReturnReminderCoreTests", dependencies: ["ReturnReminderCore"])
    ]
)
