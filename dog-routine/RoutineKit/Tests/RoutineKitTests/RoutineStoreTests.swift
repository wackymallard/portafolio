import Foundation
import Testing
@testable import RoutineKit

@MainActor
struct RoutineStoreTests {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private var file: RoutineFile { RoutineFile(url: folder.appendingPathComponent("routine.json")) }

    private func readyStore() -> RoutineStore {
        let store = RoutineStore(file: file)
        store.setUp(dogNamed: "Luna", mealsPerDay: 2, walksPerDay: 3, myName: "Juan")
        return store
    }

    @Test func everythingIsStillThereAfterRelaunch() throws {
        let store = readyStore()
        store.log(.meal, by: try #require(store.me).id)

        let relaunched = RoutineStore(file: file)
        #expect(relaunched.routine == store.routine)
        #expect(relaunched.me?.name == "Juan")
        #expect(relaunched.routine.events.count == 1)
        #expect(relaunched.storageProblem == nil)
    }

    @Test func anUnreadableFileIsKeptAndReported() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: file.url)

        let store = RoutineStore(file: file)
        #expect(store.storageProblem != nil)
        #expect(store.routine.dog == nil)
        store.setUp(dogNamed: "Luna", mealsPerDay: 2, walksPerDay: 3, myName: "Juan")

        let kept = try FileManager.default.contentsOfDirectory(atPath: folder.path).filter { $0.contains("unreadable") }
        #expect(kept.count == 1)
        let contents = try Data(contentsOf: folder.appendingPathComponent(#require(kept.first)))
        #expect(contents == Data("not json".utf8))
    }

    @Test func undoRemovesALoggedEntryAndRestoresADeletedOne() throws {
        let store = readyStore()
        let me = try #require(store.me)

        store.log(.meal, by: me.id)
        store.undoLastAction()
        #expect(store.routine.events.isEmpty)
        #expect(store.undo == nil)

        let walk = store.log(.walk, by: me.id)
        store.delete(walk)
        #expect(store.routine.events.isEmpty)
        store.undoLastAction()
        #expect(store.routine.lastEvent(of: .walk)?.id == walk.id)
    }

    @Test func onlyLocalChangesAreHandedToSharing() throws {
        let store = readyStore()
        var saved: [RecordKey] = [], removed: [RecordKey] = []
        store.onLocalChange = { saved += $0; removed += $1 }

        let mom = Member(name: "Mom", colorIndex: 1)
        let breakfast = CareEvent(kind: .meal, memberID: mom.id, date: .now)
        #expect(store.mergeFromFamily(saved: [.member(mom), .event(breakfast)], removed: []) == [])
        #expect(store.routine.lastEvent(of: .meal) == breakfast)
        #expect(saved == [])

        let walk = store.log(.walk, by: mom.id)
        store.delete(walk)
        #expect(saved == [.event(walk.id)])
        #expect(removed == [.event(walk.id)])
    }

    @Test func mergeReportsWhatTheFamilyIsMissing() throws {
        let store = readyStore()
        var dog = try #require(store.routine.dog)
        dog.name = "Lunita"
        store.update(dog)

        let stale = Dog(name: "Luna", modifiedAt: .now.addingTimeInterval(-3600))
        #expect(store.mergeFromFamily(saved: [.dog(stale)], removed: []) == [.dog])
        #expect(store.routine.dog?.name == "Lunita")
    }

    @Test func undoGoesAwayWhenSomeoneElseDeletesTheEntry() throws {
        let store = readyStore()
        let walk = store.log(.walk, by: try #require(store.me).id)
        _ = store.mergeFromFamily(saved: [], removed: [.event(walk.id)])
        #expect(store.undo == nil)
        #expect(store.routine.events.isEmpty)
    }

    @Test func beingRemovedByTheFamilyMeansChoosingWhoYouAreAgain() throws {
        let store = readyStore()
        store.remove(try #require(store.me))
        #expect(store.me == nil)
    }

    @Test func newMembersGetDifferentColorsUntilTheyRunOut() {
        let store = readyStore()
        for number in 2...10 { store.addMember(named: "Person \(number)") }
        let colors = store.routine.members.map(\.colorIndex)
        #expect(Set(colors.prefix(RoutineStore.colorCount)).count == RoutineStore.colorCount)
        #expect(colors.allSatisfy { 0..<RoutineStore.colorCount ~= $0 })
    }
}
