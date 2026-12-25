import CloudKit
import RoutineKit
import SwiftUI

struct FamilyView: View {
    private enum Sheet: Identifiable {
        case dog(Dog)
        case member(Member?)

        var id: String {
            switch self {
            case .dog: "dog"
            case .member(let member): member?.id.uuidString ?? "new"
            }
        }
    }

    @Environment(RoutineStore.self) private var store
    @Environment(FamilySharing.self) private var sharing: FamilySharing?
    @State private var sheet: Sheet?

    var body: some View {
        NavigationStack {
            Form {
                if let dog = store.routine.dog {
                    Section("Dog") {
                        Button { sheet = .dog(dog) } label: {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(dog.name).font(.headline)
                                Text("\(CareKind.meal.counted(dog.mealsPerDay)) and \(CareKind.walk.counted(dog.walksPerDay)) a day")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                }

                Section("People") {
                    ForEach(store.routine.activeMembers) { member in
                        Button { sheet = .member(member) } label: {
                            HStack(spacing: 12) {
                                Avatar(member: member)
                                Text(member.name)
                                Spacer()
                                if member.id == store.myMemberID {
                                    Text("You").foregroundStyle(.secondary)
                                }
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                    Button("Add someone", systemImage: "plus") { sheet = .member(nil) }
                }

                if let sharing {
                    SharingSection(sharing: sharing)
                } else {
                    Section {
                        Label("This device only", systemImage: "iphone")
                    } header: {
                        Text("Sharing")
                    } footer: {
                        Text("Everyone can log here by switching names on the Today screen. This copy of the app was built without sharing between phones.")
                    }
                }
            }
            .navigationTitle("Family")
        }
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .dog(let dog): DogEditor(dog: dog)
            case .member(let member): MemberEditor(member: member)
            }
        }
    }
}

private struct SharingSection: View {
    let sharing: FamilySharing

    @State private var isPreparing = false
    @State private var share: CKShare?

    var body: some View {
        Section {
            switch sharing.account {
            case .available:
                Button(action: open) {
                    HStack {
                        Label(
                            sharing.isGuest ? "Who has access" : "Invite family",
                            systemImage: sharing.isGuest ? "person.2" : "person.badge.plus")
                        Spacer()
                        if isPreparing { ProgressView() }
                    }
                }
                .disabled(isPreparing)
            case nil:
                HStack {
                    Text("Connecting to iCloud…")
                    Spacer()
                    ProgressView()
                }
            case .noAccount:
                Label("Sign in to iCloud to share", systemImage: "icloud.slash")
            default:
                Label("iCloud isn’t available right now", systemImage: "icloud.slash")
            }
        } header: {
            Text("Sharing")
        } footer: {
            VStack(alignment: .leading, spacing: 6) {
                Text(explanation)
                if sharing.account == .available, let lastUpdated = sharing.lastUpdated {
                    TimelineView(.everyMinute) { timeline in
                        Text("Updated \(elapsedText(since: lastUpdated, now: timeline.date)).")
                    }
                }
            }
        }
        .sheet(isPresented: Binding { share != nil } set: { if !$0 { share = nil } }) {
            if let share {
                CloudSharingView(share: share, container: sharing.container) {
                    if sharing.isGuest { sharing.returnToOwnRoutine() }
                } onFailure: { error in
                    sharing.problem = "The invitation couldn’t be saved. \(error.localizedDescription)"
                }
                .ignoresSafeArea()
            }
        }
    }

    private var explanation: String {
        switch sharing.account {
        case .noAccount:
            "Your entries are saved on this phone. Sign in under Settings to share them with your family."
        case .available where sharing.isGuest:
            "You joined this routine with an invitation. Everyone in it sees what you log."
        default:
            "Everyone you invite sees the same routine and logs from their own phone. They need this app and iCloud."
        }
    }

    private func open() {
        isPreparing = true
        Task {
            defer { isPreparing = false }
            do {
                share = try await sharing.share()
            } catch {
                sharing.problem = "iCloud couldn’t get the invitation ready. \(error.localizedDescription)"
            }
        }
    }
}
