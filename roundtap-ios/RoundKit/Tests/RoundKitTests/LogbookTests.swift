import Foundation
import RoundKit
import Testing

struct LogbookTests {
    private let start = Date(timeIntervalSinceReferenceDate: 820_000_000.37)

    private func logbook(tapsAt taps: TimeInterval...) -> Logbook {
        var logbook = Logbook()
        for tap in taps { logbook.tap(at: start + tap) }
        return logbook
    }

    @Test func theFirstTapStartsAndTheRestCount() {
        var logbook = Logbook()
        logbook.tap(at: start)
        #expect(logbook.current?.startedAt == start)
        #expect(logbook.current?.rounds.isEmpty == true)
        logbook.tap(at: start + 90)
        #expect(logbook.current?.rounds.count == 1)
    }

    @Test func finishedWorkoutsAreListedNewestFirst() {
        var logbook = logbook(tapsAt: 0, 60)
        let first = logbook.finish(at: start + 61)
        logbook.tap(at: start + 1000)
        logbook.tap(at: start + 1060)
        let second = logbook.finish(at: start + 1061)
        #expect(logbook.finished.map(\.id) == [second?.id, first?.id])
        #expect(logbook.current == nil)
    }

    @Test func aWorkoutWithNoRoundsIsNotKept() {
        var logbook = logbook(tapsAt: 0)
        let finished = logbook.finish(at: start + 5)
        #expect(finished == nil)
        #expect(logbook.current == nil)
        #expect(logbook.finished.isEmpty)
    }

    @Test func resumingBringsAWorkoutBack() throws {
        var logbook = logbook(tapsAt: 0, 60)
        let finished = logbook.finish(at: start + 70)
        let id = try #require(finished).id
        logbook.resume(id)
        #expect(logbook.finished.isEmpty)
        #expect(logbook.current?.id == id)
        #expect(logbook.current?.finishedAt == nil)
    }

    @Test func resumingNeverReplacesAWorkoutInProgress() throws {
        var logbook = logbook(tapsAt: 0, 60)
        let finished = logbook.finish(at: start + 70)
        let id = try #require(finished).id
        logbook.tap(at: start + 100)
        let current = logbook.current
        logbook.resume(id)
        #expect(logbook.current == current)
        #expect(logbook.finished.map(\.id) == [id])
    }

    @Test func renamingAndDeleting() throws {
        var logbook = logbook(tapsAt: 0, 60)
        let finished = logbook.finish(at: start + 70)
        let id = try #require(finished).id
        logbook.rename(id, to: "Cindy")
        #expect(logbook.finished.first?.name == "Cindy")
        logbook.delete(id)
        #expect(logbook.finished.isEmpty)
    }
}

struct LogbookFileTests {
    private let file = LogbookFile(
        url: FileManager.default.temporaryDirectory
            .appendingPathComponent("RoundKitTests-\(UUID().uuidString)/Logbook.json"))

    @Test func nothingIsLoadedBeforeTheFirstSave() throws {
        #expect(try file.load() == nil)
    }

    @Test func aWorkoutInProgressSurvivesBeingSaved() throws {
        let start = Date.now
        var logbook = Logbook()
        logbook.tap(at: start)
        logbook.tap(at: start + 83.6)
        logbook.finish(at: start + 90)
        logbook.tap(at: start + 200)
        logbook.tap(at: start + 300)
        try file.save(logbook)
        #expect(try file.load() == logbook)
    }

    @Test func anUnreadableFileIsKept() throws {
        try file.save(Logbook())
        try Data("not json".utf8).write(to: file.url)
        #expect(throws: (any Error).self) { try file.load() }
        try file.setAside()
        #expect(try file.load() == nil)
        let kept = try FileManager.default.contentsOfDirectory(atPath: file.url.deletingLastPathComponent().path)
        #expect(kept.count == 1 && kept[0].contains("unreadable"))
    }
}
