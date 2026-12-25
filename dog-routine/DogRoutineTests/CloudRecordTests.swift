import CloudKit
import Foundation
import RoutineKit
import Testing
@testable import DogRoutine

/// What one phone uploads has to come out the same on another.
struct CloudRecordTests {
    private let zone = CKRecordZone.ID(zoneName: "Family")
    private let edited = Date(timeIntervalSince1970: 1_770_000_000)

    private func uploaded(_ value: Record) -> CKRecord {
        let record = CKRecord(
            recordType: value.key.cloudType,
            recordID: CKRecord.ID(recordName: value.key.name, zoneID: zone))
        value.write(to: record)
        return record
    }

    @Test func everyKindOfRecordSurvivesTheRoundTrip() {
        let values: [Record] = [
            .dog(Dog(name: "Luna 🐶", mealsPerDay: 3, walksPerDay: 4, modifiedAt: edited)),
            .member(Member(name: "Mamá", colorIndex: 5, modifiedAt: edited)),
            .member(Member(name: "Sam", colorIndex: 1, isRemoved: true, modifiedAt: edited)),
            .event(CareEvent(kind: .meal, memberID: UUID(), date: edited - 60, modifiedAt: edited)),
            .event(CareEvent(kind: .walk, memberID: UUID(), date: edited - 90, modifiedAt: edited)),
        ]
        for value in values {
            #expect(Record(uploaded(value)) == value)
        }
    }

    @Test func recordsFromANewerVersionAreSkipped() {
        let event = uploaded(.event(CareEvent(kind: .meal, memberID: UUID(), date: edited)))
        event["kind"] = "bath"
        #expect(Record(event) == nil)

        let unknown = CKRecord(recordType: "Vet", recordID: CKRecord.ID(recordName: "vet-1", zoneID: zone))
        #expect(Record(unknown) == nil)
    }

    @Test func theShareItselfIsNotMistakenForARecord() {
        #expect(Record(CKShare(recordZoneID: zone)) == nil)
    }
}
