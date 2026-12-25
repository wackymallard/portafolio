#if DEBUG
import Foundation
import RoutineKit

extension RoutineStore {
    /// A family of four and a few days of meals and walks, for screenshots and previews.
    func loadDemo(now: Date = .now) {
        reset()
        setUp(dogNamed: "Luna", mealsPerDay: 2, walksPerDay: 3, myName: "Alex")
        guard let alex = me else { return }
        let mom = addMember(named: "Mom")
        let dad = addMember(named: "Dad")
        let sam = addMember(named: "Sam")

        let hoursAgo: [(Double, CareKind, Member)] = [
            (0.7, .walk, sam), (3.4, .meal, mom), (4.1, .walk, dad),
            (14.2, .walk, alex), (15.5, .meal, dad), (20.3, .walk, sam), (27.6, .meal, mom), (28.2, .walk, mom),
            (38.4, .walk, dad), (39.7, .meal, alex), (45.1, .walk, sam), (51.3, .meal, mom), (52.5, .walk, alex),
        ]
        for (hours, kind, member) in hoursAgo {
            log(kind, by: member.id, at: now.addingTimeInterval(-hours * 3600))
        }
        dismissUndo()
    }
}
#endif
