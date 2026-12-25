import RoutineKit
import SwiftUI

extension CareKind {
    var title: String {
        switch self {
        case .meal: "Food"
        case .walk: "Walks"
        }
    }

    var symbol: String {
        switch self {
        case .meal: "fork.knife"
        case .walk: "figure.walk"
        }
    }

    /// As in "Mom fed Luna".
    var verb: String {
        switch self {
        case .meal: "fed"
        case .walk: "walked"
        }
    }

    func counted(_ count: Int) -> String {
        switch self {
        case .meal: count == 1 ? "1 meal" : "\(count) meals"
        case .walk: count == 1 ? "1 walk" : "\(count) walks"
        }
    }

    /// For text and symbols on a card.
    var tint: Color {
        switch self {
        case .meal: Color(.foodTint)
        case .walk: Color(.walkTint)
        }
    }

    /// For buttons with white text.
    var fill: Color {
        switch self {
        case .meal: Color(.foodFill)
        case .walk: Color(.walkFill)
        }
    }
}

struct AvatarColor {
    let name: String
    let color: Color

    /// White initials are readable on every one of these. Members store a position in this list,
    /// so add new colors at the end.
    static let all: [AvatarColor] = [
        AvatarColor(name: "Indigo", color: Color(red: 0.31, green: 0.27, blue: 0.78)),
        AvatarColor(name: "Pink", color: Color(red: 0.69, green: 0.19, blue: 0.48)),
        AvatarColor(name: "Teal", color: Color(red: 0.06, green: 0.46, blue: 0.43)),
        AvatarColor(name: "Brown", color: Color(red: 0.54, green: 0.35, blue: 0.17)),
        AvatarColor(name: "Blue", color: Color(red: 0.11, green: 0.44, blue: 0.72)),
        AvatarColor(name: "Purple", color: Color(red: 0.49, green: 0.25, blue: 0.69)),
        AvatarColor(name: "Red", color: Color(red: 0.70, green: 0.20, blue: 0.29)),
        AvatarColor(name: "Olive", color: Color(red: 0.36, green: 0.42, blue: 0.12)),
    ]
}

struct Avatar: View {
    let member: Member?
    var size: CGFloat = 36

    var body: some View {
        Circle()
            .fill(member.map { AvatarColor.all[$0.colorIndex % AvatarColor.all.count].color } ?? .gray)
            .frame(width: size, height: size)
            .overlay {
                Text(member?.name.prefix(1).uppercased() ?? "?")
                    .font(.system(size: size * 0.45, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white)
            }
            .accessibilityHidden(true)
    }
}

extension Date {
    var clockText: String {
        formatted(date: .omitted, time: .shortened)
    }

    /// "Today", "Yesterday" or "Mon, Dec 21".
    var dayText: String {
        if Calendar.current.isDateInToday(self) { return "Today" }
        if Calendar.current.isDateInYesterday(self) { return "Yesterday" }
        return formatted(.dateTime.weekday().month().day())
    }
}

extension Routine {
    func name(of memberID: UUID) -> String {
        member(memberID)?.name ?? "Someone"
    }

    var dogName: String {
        dog?.name ?? "the dog"
    }
}

extension String {
    var trimmed: String {
        trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
