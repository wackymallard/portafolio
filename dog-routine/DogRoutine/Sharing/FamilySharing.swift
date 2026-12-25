import CloudKit
import Observation
import RoutineKit
import UIKit

/// Keeps the family's phones showing the same routine, through iCloud.
///
/// The person who sets up the dog is the organizer: the routine lives in one zone of their private
/// iCloud database, and inviting someone shares that whole zone. Everyone else is a guest and reads
/// and writes the same zone through their shared database.
@MainActor
@Observable
final class FamilySharing {
    /// What survives between launches.
    private struct SavedState: Codable {
        /// Whose zone this phone uses, or nil when it is this person's own.
        var hostName: String?
        var engine: CKSyncEngine.State.Serialization?
    }

    private static let zoneName = "Family"

    /// Nil until iCloud has answered.
    private(set) var account: CKAccountStatus?
    private(set) var isGuest: Bool
    private(set) var isJoining = false
    private(set) var lastUpdated: Date?
    /// An invitation waiting for a yes, because accepting it replaces the routine on this phone.
    var invitation: CKShare.Metadata?
    /// Something the person should know about.
    var problem: String?

    let container: CKContainer
    @ObservationIgnored private let store: RoutineStore
    @ObservationIgnored private let stateURL: URL
    @ObservationIgnored private var state: SavedState { didSet { saveState() } }
    @ObservationIgnored private var engine: CKSyncEngine!
    /// The latest server copy of each record seen since launch. iCloud needs it to accept an edit.
    @ObservationIgnored private var serverCopies: [CKRecord.ID: CKRecord] = [:]

    /// - Returns: nil when the app was built without family sharing.
    init?(store: RoutineStore, folder: URL) {
        guard let identifier = Bundle.main.object(forInfoDictionaryKey: "FamilySyncContainer") as? String,
              !identifier.isEmpty
        else { return nil }

        container = CKContainer(identifier: identifier)
        self.store = store
        stateURL = folder.appendingPathComponent("sharing.json")
        let saved = (try? Data(contentsOf: stateURL)).flatMap { try? JSONDecoder().decode(SavedState.self, from: $0) }
        state = saved ?? SavedState()
        isGuest = saved?.hostName != nil
    }

    func start() {
        store.onLocalChange = { [weak self] saved, removed in
            self?.upload(saved: saved, removed: removed)
        }
        startEngine()
        UIApplication.shared.registerForRemoteNotifications()
    }

    /// Checks for news right away, for when the app comes to the front.
    func refresh() async {
        account = try? await container.accountStatus()
        guard account == .available else { return }
        try? await engine.fetchChanges()
    }

    // MARK: Inviting

    /// The invitation to show in the system's sharing screen, created the first time it's needed.
    func share() async throws -> CKShare {
        let shareID = CKRecord.ID(recordName: CKRecordNameZoneWideShare, zoneID: zoneID)
        if !isGuest {
            _ = try await database.modifyRecordZones(saving: [CKRecordZone(zoneID: zoneID)], deleting: [])
            try await engine.sendChanges()
        }
        do {
            if let existing = try await database.record(for: shareID) as? CKShare { return existing }
        } catch let error as CKError where error.code == .unknownItem && !isGuest {
            // Not shared yet.
        }

        let share = CKShare(recordZoneID: zoneID)
        share[CKShare.SystemFieldKey.title] = "\(store.routine.dog?.name ?? "Our dog")’s routine"
        share.publicPermission = .none
        let (saved, _) = try await database.modifyRecords(saving: [share], deleting: [])
        guard let result = saved[share.recordID], let created = try result.get() as? CKShare else {
            throw CKError(.internalError)
        }
        return created
    }

    // MARK: Joining and leaving

    /// Handles an invitation link opened on this phone.
    func receive(_ invitation: CKShare.Metadata) {
        if invitation.participantRole == .owner {
            problem = "This is your own invitation. Send it to someone in your family."
        } else if store.routine.dog == nil {
            Task { await join(invitation) }
        } else {
            self.invitation = invitation
        }
    }

    func join(_ invitation: CKShare.Metadata) async {
        isJoining = true
        defer { isJoining = false }
        do {
            _ = try await container.accept(invitation)
        } catch {
            problem = "The invitation couldn't be accepted. \(error.localizedDescription)"
            return
        }
        useZone(of: invitation.share.recordID.zoneID.ownerName)
        await refresh()
    }

    /// Goes back to this person's own routine, after leaving the family or losing access.
    func returnToOwnRoutine() {
        useZone(of: nil)
        Task { await refresh() }
    }

    private func useZone(of hostName: String?) {
        store.reset()
        isGuest = hostName != nil
        lastUpdated = nil
        state = SavedState(hostName: hostName)
        startEngine()
    }

    // MARK: The sync engine

    private var zoneID: CKRecordZone.ID {
        CKRecordZone.ID(zoneName: Self.zoneName, ownerName: state.hostName ?? CKCurrentUserDefaultName)
    }

    private var database: CKDatabase {
        isGuest ? container.sharedCloudDatabase : container.privateCloudDatabase
    }

    private func startEngine() {
        serverCopies = [:]
        let isFirstRun = state.engine == nil
        engine = CKSyncEngine(CKSyncEngine.Configuration(
            database: database, stateSerialization: state.engine, delegate: self))
        if isFirstRun { uploadEverything() }
    }

    /// A guest's shared database also lists zones of any other family that ever invited them.
    private func isOurs(_ zone: CKRecordZone.ID) -> Bool {
        zone.zoneName == Self.zoneName && (!isGuest || zone.ownerName == state.hostName)
    }

    private func recordID(for key: RecordKey) -> CKRecord.ID {
        CKRecord.ID(recordName: key.name, zoneID: zoneID)
    }

    private func upload(saved: [RecordKey], removed: [RecordKey]) {
        engine.state.add(pendingRecordZoneChanges:
            saved.map { .saveRecord(recordID(for: $0)) } + removed.map { .deleteRecord(recordID(for: $0)) })
    }

    private func uploadEverything() {
        if !isGuest {
            engine.state.add(pendingDatabaseChanges: [.saveZone(CKRecordZone(zoneID: zoneID))])
        }
        upload(saved: store.routine.allKeys.filter { serverCopies[recordID(for: $0)] == nil }, removed: [])
    }

    private func cloudRecord(for id: CKRecord.ID) -> CKRecord? {
        guard let key = RecordKey(name: id.recordName), let value = store.routine.record(for: key) else {
            // Deleted since it was queued.
            engine.state.remove(pendingRecordZoneChanges: [.saveRecord(id)])
            return nil
        }
        let record = serverCopies[id]?.copy() as? CKRecord ?? CKRecord(recordType: key.cloudType, recordID: id)
        value.write(to: record)
        return record
    }

    private func saveState() {
        // Losing this file only means downloading everything again.
        try? JSONEncoder().encode(state).write(to: stateURL, options: .atomic)
    }

    // MARK: News from iCloud

    private func merge(_ changes: CKSyncEngine.Event.FetchedRecordZoneChanges) {
        // Something deleted here a moment ago stays deleted, even if someone else just edited it.
        let beingDeleted = Set(engine.state.pendingRecordZoneChanges.compactMap { change -> CKRecord.ID? in
            if case .deleteRecord(let id) = change { id } else { nil }
        })
        let records = changes.modifications.map(\.record).filter {
            isOurs($0.recordID.zoneID) && !beingDeleted.contains($0.recordID)
        }
        let deleted = changes.deletions.map(\.recordID).filter { isOurs($0.zoneID) }
        for record in records { serverCopies[record.recordID] = record }
        for id in deleted { serverCopies[id] = nil }

        let newerHere = store.mergeFromFamily(
            saved: records.compactMap(Record.init),
            removed: deleted.compactMap { RecordKey(name: $0.recordName) })
        upload(saved: newerHere, removed: [])
    }

    private func finishUpload(_ sent: CKSyncEngine.Event.SentRecordZoneChanges) {
        for record in sent.savedRecords { serverCopies[record.recordID] = record }
        for id in sent.deletedRecordIDs { serverCopies[id] = nil }

        for failure in sent.failedRecordSaves {
            let id = failure.record.recordID
            switch failure.error.code {
            case .serverRecordChanged:
                // Someone else edited the same thing first. Keep whichever edit is newer.
                guard let theirs = failure.error.serverRecord else { continue }
                serverCopies[id] = theirs
                let newerHere = store.mergeFromFamily(saved: [Record(theirs)].compactMap { $0 }, removed: [])
                upload(saved: newerHere, removed: [])

            case .unknownItem:
                // It was deleted in iCloud but changed here, so it goes up again as new.
                serverCopies[id] = nil
                engine.state.add(pendingRecordZoneChanges: [.saveRecord(id)])

            case .batchRequestFailed:
                // Nothing wrong with this entry; another one in the same batch failed.
                engine.state.add(pendingRecordZoneChanges: [.saveRecord(id)])

            case .zoneNotFound where !isGuest, .userDeletedZone where !isGuest:
                serverCopies = [:]
                uploadEverything()

            case .networkFailure, .networkUnavailable, .zoneBusy, .serviceUnavailable, .requestRateLimited,
                 .notAuthenticated, .operationCancelled, .zoneNotFound, .userDeletedZone:
                // The engine tries again by itself, or the zone's own deletion event follows.
                break

            case .quotaExceeded:
                problem = isGuest
                    ? "The iCloud storage of the person who invited you is full, so new entries can't be shared."
                    : "Your iCloud storage is full, so new entries can't be shared with your family."

            default:
                problem = "An entry couldn't be shared with your family. \(failure.error.localizedDescription)"
            }
        }
    }

    private func handleDeletedZones(_ deletions: [CKDatabase.DatabaseChange.Deletion]) {
        guard let deletion = deletions.first(where: { isOurs($0.zoneID) }) else { return }
        if isGuest {
            returnToOwnRoutine()
            problem = "The routine you joined is no longer shared with you."
        } else if deletion.reason == .purged {
            // The person erased the app's data from their iCloud settings.
            store.reset()
        } else {
            serverCopies = [:]
            uploadEverything()
        }
    }

    private func handleAccountChange(_ change: CKSyncEngine.Event.AccountChange) {
        switch change.changeType {
        case .signIn:
            uploadEverything()
        case .switchAccounts:
            returnToOwnRoutine()
        case .signOut:
            // The routine stays on this phone and keeps working without iCloud.
            break
        @unknown default:
            break
        }
        Task { account = try? await container.accountStatus() }
    }
}

extension FamilySharing: CKSyncEngineDelegate {
    func handleEvent(_ event: CKSyncEngine.Event, syncEngine: CKSyncEngine) async {
        // Ignore what is left over from the engine of a family this phone just left.
        guard syncEngine === engine else { return }

        switch event {
        case .stateUpdate(let update): state.engine = update.stateSerialization
        case .accountChange(let change): handleAccountChange(change)
        case .fetchedDatabaseChanges(let changes): handleDeletedZones(changes.deletions)
        case .fetchedRecordZoneChanges(let changes): merge(changes)
        case .sentRecordZoneChanges(let sent): finishUpload(sent)
        case .didFetchChanges: lastUpdated = .now
        default: break
        }
    }

    func nextRecordZoneChangeBatch(
        _ context: CKSyncEngine.SendChangesContext, syncEngine: CKSyncEngine
    ) async -> CKSyncEngine.RecordZoneChangeBatch? {
        guard syncEngine === engine else { return nil }
        let changes = syncEngine.state.pendingRecordZoneChanges.filter(context.options.scope.contains)
        return await CKSyncEngine.RecordZoneChangeBatch(pendingChanges: changes) { id in
            await self.cloudRecord(for: id)
        }
    }
}
