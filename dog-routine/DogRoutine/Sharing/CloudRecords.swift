import CloudKit
import RoutineKit

extension RecordKey {
    var cloudType: CKRecord.RecordType {
        switch self {
        case .dog: "Dog"
        case .member: "Member"
        case .event: "CareEvent"
        }
    }
}

extension Record {
    func write(to record: CKRecord) {
        record["modifiedAt"] = modifiedAt
        switch self {
        case .dog(let dog):
            record["name"] = dog.name
            record["mealsPerDay"] = dog.mealsPerDay
            record["walksPerDay"] = dog.walksPerDay
        case .member(let member):
            record["name"] = member.name
            record["colorIndex"] = member.colorIndex
            record["isRemoved"] = member.isRemoved ? 1 : 0
        case .event(let event):
            record["kind"] = event.kind.rawValue
            record["memberID"] = event.memberID.uuidString
            record["date"] = event.date
        }
    }

    /// Nil for anything this version of the app doesn't understand, such as the share itself.
    init?(_ record: CKRecord) {
        guard let key = RecordKey(name: record.recordID.recordName),
              key.cloudType == record.recordType,
              let modifiedAt = record["modifiedAt"] as? Date
        else { return nil }

        switch key {
        case .dog:
            guard let name = record["name"] as? String,
                  let mealsPerDay = record["mealsPerDay"] as? Int,
                  let walksPerDay = record["walksPerDay"] as? Int
            else { return nil }
            self = .dog(Dog(
                name: name, mealsPerDay: mealsPerDay, walksPerDay: walksPerDay, modifiedAt: modifiedAt))

        case .member(let id):
            guard let name = record["name"] as? String,
                  let colorIndex = record["colorIndex"] as? Int
            else { return nil }
            self = .member(Member(
                id: id, name: name, colorIndex: colorIndex,
                isRemoved: record["isRemoved"] as? Int == 1, modifiedAt: modifiedAt))

        case .event(let id):
            guard let kind = (record["kind"] as? String).flatMap(CareKind.init),
                  let memberID = (record["memberID"] as? String).flatMap(UUID.init),
                  let date = record["date"] as? Date
            else { return nil }
            self = .event(CareEvent(id: id, kind: kind, memberID: memberID, date: date, modifiedAt: modifiedAt))
        }
    }
}
