import Foundation

/// Lets the UI tests run on their own data. Release builds ignore all of it.
enum LaunchOptions {
    static var storageFolder: URL {
        let support = URL.applicationSupportDirectory
        #if DEBUG
        if let name = UserDefaults.standard.string(forKey: "testStorage") {
            let folder = support.appendingPathComponent("Tests/\(name)", isDirectory: true)
            if ProcessInfo.processInfo.arguments.contains("--fresh") {
                try? FileManager.default.removeItem(at: folder)
            }
            return folder
        }
        #endif
        return support.appendingPathComponent("Routine", isDirectory: true)
    }

    #if DEBUG
    static var usesDemoData: Bool {
        ProcessInfo.processInfo.arguments.contains("--demo")
    }
    #endif
}
