public enum TaskCategory: String, CaseIterable, Sendable {
    case safety, heatingCooling, plumbing, exterior, kitchenLaundry, other

    public var title: String {
        switch self {
        case .safety: "Safety"
        case .heatingCooling: "Heating & cooling"
        case .plumbing: "Plumbing"
        case .exterior: "Outside"
        case .kitchenLaundry: "Kitchen & laundry"
        case .other: "Other"
        }
    }
}

/// A common maintenance job the homeowner can add with one tap.
public struct TaskTemplate: Identifiable, Sendable {
    /// When the job should first come due.
    public enum Start: Hashable, Sendable {
        /// We can't know when it was last done, so first dates are spread over
        /// the coming weeks instead of all landing on the same day.
        case inDays(Int)
        /// The 1st of whichever of these months comes next. Northern Hemisphere months.
        case months([Int])
    }

    /// Stored with saved tasks. Don't change one after release.
    public let id: String
    public let title: String
    public let category: TaskCategory
    public let rule: RepeatRule
    public let start: Start
    public let leadDays: Int
    public let notes: String

    public func firstDue(from today: CalendarDay, southernHemisphere: Bool) -> CalendarDay {
        switch start {
        case .inDays(let days):
            return today.adding(days, .day)
        case .months(let months):
            let shift = southernHemisphere ? 6 : 0
            return months
                .map { month in
                    let local = (month - 1 + shift) % 12 + 1
                    let thisYear = CalendarDay(year: today.year, month: local, day: 1)
                    return thisYear > today ? thisYear : thisYear.adding(1, .year)
                }
                .min()!
        }
    }
}

extension TaskTemplate {
    public static let all: [TaskTemplate] = [
        // Safety
        .init(
            id: "test-alarms", title: "Test smoke and CO alarms", category: .safety,
            rule: .init(every: 1, .month), start: .inDays(3), leadDays: 0,
            notes: "Hold the test button on each alarm until it sounds. Replace any alarm more than 10 years old."),
        .init(
            id: "alarm-batteries", title: "Replace alarm batteries", category: .safety,
            rule: .init(every: 1, .year), start: .inDays(17), leadDays: 3,
            notes: "Skip alarms with a sealed 10-year battery."),
        .init(
            id: "fire-extinguisher", title: "Check fire extinguishers", category: .safety,
            rule: .init(every: 1, .month), start: .inDays(5), leadDays: 0,
            notes: "The needle should be in the green, the pin in place, and nothing blocking the way to it."),
        .init(
            id: "test-gfci", title: "Test GFCI outlets", category: .safety,
            rule: .init(every: 1, .month), start: .inDays(8), leadDays: 0,
            notes: "Press Test, check that the power cuts out, then press Reset."),
        .init(
            id: "garage-door", title: "Test garage door auto-reverse", category: .safety,
            rule: .init(every: 1, .month), start: .inDays(12), leadDays: 0,
            notes: "Lay a flat piece of wood under the door and close it. The door should touch the wood and go back up."),

        // Heating & cooling
        .init(
            id: "hvac-filter", title: "Replace air filter", category: .heatingCooling,
            rule: .init(every: 3, .month), start: .inDays(7), leadDays: 3,
            notes: "The size is printed on the frame. Thin filters and homes with pets may need a new one every month or two."),
        .init(
            id: "cooling-tuneup", title: "Book air conditioning service", category: .heatingCooling,
            rule: .init(every: 1, .year, from: .calendar), start: .months([4]), leadDays: 14,
            notes: "Have it looked at before the first hot week, when technicians get busy."),
        .init(
            id: "heating-tuneup", title: "Book heating service", category: .heatingCooling,
            rule: .init(every: 1, .year, from: .calendar), start: .months([9]), leadDays: 14,
            notes: "Have it looked at before the first cold week, when technicians get busy."),
        .init(
            id: "chimney", title: "Book chimney inspection", category: .heatingCooling,
            rule: .init(every: 1, .year, from: .calendar), start: .months([9]), leadDays: 21,
            notes: "Have the chimney inspected, and swept if it needs it, before the first fire of the season."),

        // Plumbing
        .init(
            id: "water-heater", title: "Flush water heater", category: .plumbing,
            rule: .init(every: 1, .year), start: .inDays(28), leadDays: 3,
            notes: "Clears sediment from the tank. Turn off the power or gas first and follow the manual. Tankless heaters need descaling instead."),
        .init(
            id: "leak-check", title: "Check under sinks for leaks", category: .plumbing,
            rule: .init(every: 3, .month), start: .inDays(10), leadDays: 0,
            notes: "Look and feel for damp around pipes, shutoff valves, and the back of the toilet."),
        .init(
            id: "main-shutoff", title: "Test main water shutoff", category: .plumbing,
            rule: .init(every: 1, .year), start: .inDays(24), leadDays: 0,
            notes: "Close it, check that a tap runs dry, then open it again. Make sure everyone at home knows where it is."),
        .init(
            id: "sump-pump", title: "Test sump pump", category: .plumbing,
            rule: .init(every: 3, .month), start: .inDays(14), leadDays: 0,
            notes: "Pour a bucket of water into the pit. The pump should start, empty it, and stop."),
        .init(
            id: "septic", title: "Book septic tank inspection", category: .plumbing,
            rule: .init(every: 3, .year), start: .inDays(45), leadDays: 14,
            notes: "Most tanks are inspected every 3 years and pumped every 3 to 5."),

        // Outside
        .init(
            id: "gutters", title: "Clean gutters", category: .exterior,
            rule: .init(every: 6, .month, from: .calendar), start: .months([5, 11]), leadDays: 7,
            notes: "Clear leaves, then run a hose to check that the downspouts drain away from the house."),
        .init(
            id: "faucets", title: "Drain outdoor faucets", category: .exterior,
            rule: .init(every: 1, .year, from: .calendar), start: .months([10]), leadDays: 7,
            notes: "Disconnect hoses, close the indoor shutoff, and open the faucet to drain it before the first freeze."),
        .init(
            id: "weatherstripping", title: "Check caulk and weatherstripping", category: .exterior,
            rule: .init(every: 1, .year, from: .calendar), start: .months([9]), leadDays: 7,
            notes: "Look for gaps around windows and doors, and reseal any that let in air."),
        .init(
            id: "roof", title: "Look over the roof", category: .exterior,
            rule: .init(every: 1, .year, from: .calendar), start: .months([4]), leadDays: 0,
            notes: "From the ground, with binoculars, look for missing or curled shingles and loose flashing."),
        .init(
            id: "deck", title: "Reseal deck", category: .exterior,
            rule: .init(every: 2, .year, from: .calendar), start: .months([6]), leadDays: 14,
            notes: "If water soaks in instead of beading up, it's time. You need a few dry days in a row."),

        // Kitchen & laundry
        .init(
            id: "dryer-vent", title: "Clean dryer vent duct", category: .kitchenLaundry,
            rule: .init(every: 1, .year), start: .inDays(21), leadDays: 3,
            notes: "Lint in the duct is a fire risk. Do it sooner if clothes take longer to dry than they used to."),
        .init(
            id: "range-hood", title: "Clean range hood filter", category: .kitchenLaundry,
            rule: .init(every: 3, .month), start: .inDays(19), leadDays: 0,
            notes: "Soak metal filters in hot water with dish soap. Charcoal filters are replaced, not washed."),
        .init(
            id: "fridge-filter", title: "Replace fridge water filter", category: .kitchenLaundry,
            rule: .init(every: 6, .month), start: .inDays(26), leadDays: 7,
            notes: "Write the filter's model number here so it's easy to reorder."),
        .init(
            id: "fridge-coils", title: "Clean refrigerator coils", category: .kitchenLaundry,
            rule: .init(every: 1, .year), start: .inDays(35), leadDays: 0,
            notes: "Unplug the fridge and vacuum the coils at the back or behind the bottom grille."),
        .init(
            id: "dishwasher-filter", title: "Clean dishwasher filter", category: .kitchenLaundry,
            rule: .init(every: 1, .month), start: .inDays(15), leadDays: 0,
            notes: "Twist it out from the bottom of the tub and rinse it under the tap."),
    ]
}
