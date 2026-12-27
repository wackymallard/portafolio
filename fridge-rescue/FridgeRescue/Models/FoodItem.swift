import Foundation
import SwiftData

/// A food the user is tracking, or one they have already eaten or tossed.
@Model
final class FoodItem {
    var id = UUID()
    var name = ""
    var quantity = ""
    var remindersOn = true
    /// When the current expiry date was set. See `ReminderCandidate.trackedSince`.
    var trackedSince = Date.now
    /// When the food was marked eaten or tossed.
    var resolvedOn: Date?

    // SwiftData can only filter and sort on simple stored types, so these hold raw values.
    private(set) var expiryKey = 0
    private(set) var outcomeRaw: String?
    private var categoryRaw = FoodCategory.other.rawValue
    private var locationRaw = StorageLocation.fridge.rawValue

    init(_ draft: FoodDraft, now: Date = .now) {
        apply(draft, now: now)
    }

    var expiry: CalendarDay { CalendarDay(key: expiryKey) }
    var category: FoodCategory { FoodCategory(rawValue: categoryRaw) ?? .other }
    var location: StorageLocation { StorageLocation(rawValue: locationRaw) ?? .fridge }
    var outcome: Outcome? { outcomeRaw.flatMap(Outcome.init) }

    var reminderCandidate: ReminderCandidate {
        ReminderCandidate(name: name, expiry: expiry, trackedSince: trackedSince)
    }

    func apply(_ draft: FoodDraft, now: Date = .now) {
        if draft.expiry != expiry || (draft.remindersOn && !remindersOn) {
            trackedSince = now
        }
        name = draft.trimmedName
        quantity = draft.quantity.trimmingCharacters(in: .whitespacesAndNewlines)
        categoryRaw = draft.category.rawValue
        locationRaw = draft.location.rawValue
        expiryKey = draft.expiry.key
        remindersOn = draft.remindersOn
    }

    func resolve(as outcome: Outcome, on date: Date = .now) {
        outcomeRaw = outcome.rawValue
        resolvedOn = date
    }

    func putBack() {
        outcomeRaw = nil
        resolvedOn = nil
    }

    /// Foods still in the fridge, soonest expiry first.
    static var tracked: FetchDescriptor<FoodItem> {
        FetchDescriptor(
            predicate: #Predicate { $0.outcomeRaw == nil },
            sortBy: [SortDescriptor(\.expiryKey), SortDescriptor(\.name)]
        )
    }

    /// Foods eaten or tossed, most recent first.
    static var resolved: FetchDescriptor<FoodItem> {
        FetchDescriptor(
            predicate: #Predicate { $0.outcomeRaw != nil },
            sortBy: [SortDescriptor(\.resolvedOn, order: .reverse)]
        )
    }
}

/// The values being edited in the form, kept apart from the stored food until the user saves.
struct FoodDraft: Equatable {
    var name = ""
    var category = FoodCategory.other
    var location = StorageLocation.fridge
    var quantity = ""
    var expiry: CalendarDay
    var remindersOn = true

    var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
}

extension FoodDraft {
    init(_ item: FoodItem) {
        self.init(
            name: item.name, category: item.category, location: item.location,
            quantity: item.quantity, expiry: item.expiry, remindersOn: item.remindersOn
        )
    }
}
