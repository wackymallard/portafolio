import RoundKit
import SwiftUI

/// The big button takes the color of a bumper plate and moves to the next one with every
/// round, so a tap can be seen to count from across the floor.
struct Plate {
    let fill: Color
    /// Readable on the fill at any size.
    let ink: Color

    static let chalk = Plate(fill: Color(red: 0.949, green: 0.941, blue: 0.918), ink: .plateBlack)

    /// Chalk before the start, then red, blue, yellow, green, and red again.
    static func after(rounds: Int?) -> Plate {
        guard let rounds else { return chalk }
        return colors[rounds % colors.count]
    }

    private static let colors = [
        Plate(fill: Color(red: 0.812, green: 0.125, blue: 0.153), ink: .white),
        Plate(fill: Color(red: 0.106, green: 0.341, blue: 0.769), ink: .white),
        Plate(fill: Color(red: 0.965, green: 0.773, blue: 0), ink: .plateBlack),
        Plate(fill: Color(red: 0.043, green: 0.478, blue: 0.231), ink: .white),
    ]
}

extension Color {
    static let plateBlack = Color(white: 0.067)
    static let control = Color(white: 0.13)
}

extension Font {
    /// Tall, narrow and heavy, like the numbers on a gym clock.
    static func scoreboard(_ size: CGFloat) -> Font {
        .system(size: size, weight: .black).width(.compressed)
    }
}

extension Int {
    /// "1 round", "5 rounds"
    var roundsText: String { self == 1 ? "1 round" : "\(self) rounds" }
}

extension Workout {
    var title: String {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? "Workout" : name
    }

    /// "Today at 6:12 PM", "Mon, Dec 21 at 6:12 PM"
    var dateText: String {
        let day = if Calendar.current.isDateInToday(startedAt) {
            "Today"
        } else if Calendar.current.isDateInYesterday(startedAt) {
            "Yesterday"
        } else {
            startedAt.formatted(.dateTime.weekday().month().day())
        }
        return "\(day) at \(startedAt.formatted(date: .omitted, time: .shortened))"
    }
}
