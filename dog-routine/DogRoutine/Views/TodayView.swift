import RoutineKit
import SwiftUI

/// Who was last, and one tap to say "I did it".
struct TodayView: View {
    /// A tap on "I fed Luna" that needs a second look first.
    private struct Question {
        let kind: CareKind
        let caution: Routine.Caution
    }

    @Environment(RoutineStore.self) private var store
    @State private var question: Question?
    @State private var isAsking = false
    @State private var entry: EntryEditor.Subject?

    var body: some View {
        NavigationStack {
            TimelineView(.everyMinute) { timeline in
                ScrollView {
                    VStack(spacing: 16) {
                        LoggingAsMenu()
                            .frame(maxWidth: .infinity, alignment: .leading)
                        ForEach(CareKind.allCases) { kind in
                            CareCard(kind: kind, now: timeline.date) { log(kind) }
                        }
                        TodayList(day: timeline.date) { entry = .existing($0) }
                    }
                    .padding(.horizontal)
                    .padding(.bottom)
                }
            }
            .background(Color(uiColor: .systemGroupedBackground))
            .navigationTitle(store.routine.dogName)
            .toolbar {
                Button("Add entry", systemImage: "plus") { entry = .new }
            }
            .undoBanner()
        }
        .sheet(item: $entry) { EntryEditor(subject: $0) }
        .alert(
            question.map { $0.caution.title(for: $0.kind, in: store.routine) } ?? "",
            isPresented: $isAsking, presenting: question
        ) { question in
            Button("Log it anyway") { save(question.kind) }
            Button("Cancel", role: .cancel) {}
        } message: { question in
            Text(question.caution.explanation(for: question.kind, in: store.routine, now: .now))
        }
        .sensoryFeedback(trigger: store.undo) { _, undo in
            if case .logged = undo { .success } else { nil }
        }
    }

    private func log(_ kind: CareKind) {
        if let caution = store.routine.caution(logging: kind, at: .now) {
            question = Question(kind: kind, caution: caution)
            isAsking = true
        } else {
            save(kind)
        }
    }

    private func save(_ kind: CareKind) {
        guard let me = store.me else { return }
        store.log(kind, by: me.id)
    }
}

extension Routine.Caution {
    func title(for kind: CareKind, in routine: Routine) -> String {
        switch self {
        case .tooSoon:
            "\(routine.dogName) was already \(kind.verb)"
        case .fullyFed(let count, _):
            "\(routine.dogName) already had \(kind.counted(count)) today"
        }
    }

    func explanation(for kind: CareKind, in routine: Routine, now: Date) -> String {
        switch self {
        case .tooSoon(let last), .fullyFed(_, let last):
            "\(routine.name(of: last.memberID)) \(kind.verb) \(routine.dogName) "
                + "\(elapsedText(since: last.date, now: now)), at \(last.date.clockText)."
        }
    }
}

/// Several people can share one phone, so switching is always within reach.
private struct LoggingAsMenu: View {
    @Environment(RoutineStore.self) private var store

    var body: some View {
        Menu {
            Picker("Logging as", selection: Binding { store.me } set: { if let me = $0 { store.identify(as: me) } }) {
                ForEach(store.routine.activeMembers) { member in
                    Text(member.name).tag(Optional(member))
                }
            }
        } label: {
            HStack(spacing: 8) {
                Avatar(member: store.me, size: 24)
                Text("Logging as **\(store.me?.name ?? "")**")
                Image(systemName: "chevron.up.chevron.down")
                    .font(.caption)
                    .accessibilityHidden(true)
            }
            .font(.subheadline)
            .foregroundStyle(Color.accentColor)
            .frame(minHeight: 44)
        }
        .accessibilityIdentifier("loggingAs")
    }
}

private struct CareCard: View {
    let kind: CareKind
    let now: Date
    let log: () -> Void

    @Environment(RoutineStore.self) private var store
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            let header = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout())
            header {
                Label(kind.title, systemImage: kind.symbol)
                    .font(.headline)
                    .foregroundStyle(kind.tint)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                DailyProgress(
                    kind: kind, count: store.routine.count(of: kind, on: now),
                    goal: store.routine.dog?.dailyGoal(for: kind) ?? 0)
            }

            if let last = store.routine.lastEvent(of: kind) {
                LastTime(event: last, now: now)
            } else {
                Text("Nobody has \(kind.verb) \(store.routine.dogName) yet.")
                    .foregroundStyle(.secondary)
            }

            Button(action: log) {
                Text("I \(kind.verb) \(store.routine.dogName)")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.roundedRectangle(radius: 14))
            .controlSize(.large)
            .tint(kind.fill)
            .accessibilityIdentifier("log-\(kind.rawValue)")
        }
        .padding(20)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: .rect(cornerRadius: 24))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("card-\(kind.rawValue)")
    }
}

private struct LastTime: View {
    let event: CareEvent
    let now: Date

    @Environment(RoutineStore.self) private var store
    @ScaledMetric(relativeTo: .title) private var avatarSize = 56

    private var elapsed: String {
        elapsedText(since: event.date, now: now)
    }

    var body: some View {
        HStack(spacing: 14) {
            Avatar(member: store.routine.member(event.memberID), size: min(avatarSize, 88))
            VStack(alignment: .leading, spacing: 2) {
                Text(store.routine.name(of: event.memberID))
                    .font(.system(.title, design: .rounded, weight: .bold))
                    .lineLimit(2)
                Text(elapsed.prefix(1).uppercased() + elapsed.dropFirst())
                    .font(.headline)
                Text("\(event.date.dayText) at \(event.date.clockText)")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel(
            "Last \(event.kind.verb) by \(store.routine.name(of: event.memberID)), "
                + "\(elapsed), \(event.date.dayText) at \(event.date.clockText)")
        .accessibilityIdentifier("last-\(event.kind.rawValue)")
    }
}

private struct DailyProgress: View {
    let kind: CareKind
    let count: Int
    let goal: Int

    var body: some View {
        HStack(spacing: 6) {
            if count >= goal {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(kind.tint)
                    .accessibilityHidden(true)
            }
            Text(count > goal ? "\(count) today" : "\(count) of \(goal) today")
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
        .font(.subheadline.weight(.medium))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("progress-\(kind.rawValue)")
    }
}

private struct TodayList: View {
    let day: Date
    let edit: (CareEvent) -> Void

    @Environment(RoutineStore.self) private var store

    var body: some View {
        let events = store.routine.events(on: day)
        if !events.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Text("Earlier today")
                    .font(.headline)
                    .padding(.leading, 4)
                    .accessibilityAddTraits(.isHeader)
                VStack(spacing: 0) {
                    ForEach(events) { event in
                        Button { edit(event) } label: {
                            EventRow(event: event)
                                .padding(.horizontal, 16)
                                .padding(.vertical, 10)
                        }
                        .buttonStyle(.plain)
                        if event != events.last { Divider().padding(.leading, 62) }
                    }
                }
                .background(Color(uiColor: .secondarySystemGroupedBackground), in: .rect(cornerRadius: 24))
            }
            .padding(.top, 8)
        }
    }
}
