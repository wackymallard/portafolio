import Foundation
import Observation

/// The routine as the app sees it: every change is saved to disk and handed to family sharing.
@MainActor
@Observable
public final class RoutineStore {
    /// How many avatar colors the app offers.
    public nonisolated static let colorCount = 8

    public enum Undo: Equatable, Sendable {
        case logged(CareEvent)
        case deleted(CareEvent)

        public var event: CareEvent {
            switch self {
            case .logged(let event), .deleted(let event): event
            }
        }
    }

    public private(set) var routine: Routine
    public private(set) var myMemberID: UUID?
    /// The last thing that can still be taken back.
    public private(set) var undo: Undo?
    /// Something to tell the person about reading or writing the file.
    public var storageProblem: String?

    /// Called after a change made on this phone, but not after one that arrived from another.
    @ObservationIgnored public var onLocalChange: ((_ saved: [RecordKey], _ removed: [RecordKey]) -> Void)?
    @ObservationIgnored private let file: RoutineFile

    public init(file: RoutineFile) {
        self.file = file
        do {
            let saved = try file.load() ?? SavedRoutine()
            routine = saved.routine
            myMemberID = saved.myMemberID
        } catch {
            routine = Routine()
            try? file.setAside()
            storageProblem = "The saved routine couldn't be read, so the app is starting fresh. "
                + "The old file was kept on this device."
        }
    }

    /// The person using this phone, or nil if they haven't said yet.
    public var me: Member? {
        myMemberID.flatMap(routine.member).flatMap { $0.isRemoved ? nil : $0 }
    }

    // MARK: Setting up

    public func setUp(dogNamed name: String, mealsPerDay: Int, walksPerDay: Int, myName: String) {
        let me = newMember(named: myName)
        myMemberID = me.id
        apply(saving: [
            .dog(Dog(name: name, mealsPerDay: mealsPerDay, walksPerDay: walksPerDay)),
            .member(me),
        ])
    }

    public func identify(as member: Member) {
        myMemberID = member.id
        writeFile()
    }

    // MARK: Logging

    @discardableResult
    public func log(_ kind: CareKind, by memberID: UUID, at date: Date = .now) -> CareEvent {
        let event = CareEvent(kind: kind, memberID: memberID, date: date)
        apply(saving: [.event(event)])
        undo = .logged(event)
        return event
    }

    public func update(_ event: CareEvent) {
        var event = event
        event.modifiedAt = .now
        apply(saving: [.event(event)])
        undo = nil
    }

    public func delete(_ event: CareEvent) {
        apply(removing: [.event(event.id)])
        undo = .deleted(event)
    }

    public func undoLastAction() {
        switch undo {
        case .logged(let event):
            apply(removing: [.event(event.id)])
        case .deleted(var event):
            event.modifiedAt = .now
            apply(saving: [.event(event)])
        case nil:
            break
        }
        undo = nil
    }

    public func dismissUndo() {
        undo = nil
    }

    // MARK: The dog and the family

    public func update(_ dog: Dog) {
        var dog = dog
        dog.modifiedAt = .now
        apply(saving: [.dog(dog)])
    }

    @discardableResult
    public func addMember(named name: String) -> Member {
        let member = newMember(named: name)
        apply(saving: [.member(member)])
        return member
    }

    public func update(_ member: Member) {
        var member = member
        member.modifiedAt = .now
        apply(saving: [.member(member)])
    }

    public func remove(_ member: Member) {
        var member = member
        member.isRemoved = true
        update(member)
    }

    private func newMember(named name: String) -> Member {
        let used = Set(routine.activeMembers.map(\.colorIndex))
        let free = (0..<Self.colorCount).first { !used.contains($0) }
        return Member(name: name, colorIndex: free ?? routine.members.count % Self.colorCount)
    }

    // MARK: Changes from other phones

    /// - Returns: the records where this phone has a newer version that the others still need.
    public func mergeFromFamily(saved: [Record], removed: [RecordKey]) -> [RecordKey] {
        var newerHere: [RecordKey] = []
        for record in saved where !routine.merge(record) {
            newerHere.append(record.key)
        }
        for key in removed {
            routine.remove(key)
            if let undo, key == .event(undo.event.id) { self.undo = nil }
        }
        writeFile()
        return newerHere
    }

    /// Forgets everything on this phone, for joining or leaving another family's routine.
    public func reset() {
        routine = Routine()
        myMemberID = nil
        undo = nil
        writeFile()
    }

    // MARK: Saving

    private func apply(saving records: [Record] = [], removing keys: [RecordKey] = []) {
        for record in records { routine.save(record) }
        for key in keys { routine.remove(key) }
        writeFile()
        onLocalChange?(records.map(\.key), keys)
    }

    private func writeFile() {
        do {
            try file.save(SavedRoutine(routine: routine, myMemberID: myMemberID))
        } catch {
            storageProblem = "Your last change couldn't be saved: \(error.localizedDescription)"
        }
    }
}
