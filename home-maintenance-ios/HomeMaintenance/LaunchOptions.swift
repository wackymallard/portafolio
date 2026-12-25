import Foundation
import MaintenanceKit
import SwiftUI

/// Switches used by the UI tests. Release builds ignore them.
@MainActor
enum LaunchOptions {
    nonisolated static var usesTemporaryData: Bool { has("-temporaryData") }

    /// Nil follows the phone's setting.
    nonisolated static var colorScheme: ColorScheme? { has("-dark") ? .dark : has("-light") ? .light : nil }

    private nonisolated static func has(_ flag: String) -> Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains(flag)
        #else
            false
        #endif
    }

    #if DEBUG
        static func addSampleTasks(to store: TaskStore) {
            guard usesTemporaryData else { return }
            if has("-oneTaskDueToday") {
                store.addSample("hvac-filter", dueIn: 0)
            }
            if has("-sampleHome") {
                store.addSample("hvac-filter", dueIn: -4, doneDaysAgo: [96, 188])
                store.addSample("test-alarms", dueIn: 0, doneDaysAgo: [31, 60, 92])
                store.addSample("leak-check", dueIn: 2, doneDaysAgo: [89])
                store.addSample("dishwasher-filter", dueIn: 6, doneDaysAgo: [24, 55])
                store.addSample("dryer-vent", dueIn: 13)
                store.addSample("water-heater", dueIn: 28)
                store.addSample("cooling-tuneup", dueIn: 97)
                store.addSample("gutters", dueIn: 127, doneDaysAgo: [50])
                store.addSample("faucets", dueIn: 280, doneDaysAgo: [81])
            }
        }
    #endif
}

#if DEBUG
    extension TaskStore {
        fileprivate func addSample(_ templateID: String, dueIn days: Int, doneDaysAgo: [Int] = []) {
            let template = TaskTemplate.all.first { $0.id == templateID }!
            let task = MaintenanceTask(template: template, due: today.adding(days, .day))
            let target = task.schedule
            insertSample(task)
            for ago in doneDaysAgo.sorted(by: >) {
                complete(task, on: today.adding(-ago, .day))
            }
            update { task.schedule = target }
            undoable = nil
        }
    }
#endif
