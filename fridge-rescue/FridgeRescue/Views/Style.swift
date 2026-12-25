import SwiftData
import SwiftUI

extension Urgency {
    /// Only food that needs eating soon gets a solid color, so it stands out from the rest of the list.
    var tileFill: Color {
        switch self {
        case .expired: Color(.urgencyExpired)
        case .today: Color(.urgencyToday)
        case .soon: Color(.urgencySoon)
        case .thisWeek, .later: Color.accentColor.opacity(0.14)
        }
    }

    var tileText: Color {
        switch self {
        case .expired, .today, .soon: .white
        case .thisWeek, .later: .accentColor
        }
    }
}

extension StorageLocation {
    var symbol: String {
        switch self {
        case .fridge: "refrigerator"
        case .freezer: "snowflake"
        case .pantry: "cabinet"
        }
    }
}

extension Outcome {
    var symbol: String {
        switch self {
        case .eaten: "checkmark"
        case .tossed: "trash"
        }
    }

    /// For text and numbers on the list background.
    var textColor: Color {
        switch self {
        case .eaten: .accentColor
        case .tossed: Color(.tossedText)
        }
    }

    /// For buttons with white labels on top.
    var buttonFill: Color {
        switch self {
        case .eaten: Color(.brandFill)
        case .tossed: Color(.urgencyToday)
        }
    }
}

extension CalendarDay {
    /// For example "Fri 25 Dec", with the year added when it is not this year.
    var label: String {
        let isThisYear = year == CalendarDay(.now).year
        let style = Date.FormatStyle.dateTime.weekday(.abbreviated).day().month(.abbreviated)
        return date().formatted(isThisYear ? style : style.year())
    }
}
