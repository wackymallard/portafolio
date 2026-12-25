import RoutineKit
import SwiftUI

struct RootView: View {
    @Environment(RoutineStore.self) private var store
    @Environment(FamilySharing.self) private var sharing: FamilySharing?

    var body: some View {
        content
            .alert("Something went wrong", isPresented: hasStorageProblem) {
                Button("OK") {}
            } message: {
                Text(store.storageProblem ?? "")
            }
            .alert("Family sharing", isPresented: hasSharingProblem) {
                Button("OK") {}
            } message: {
                Text(sharing?.problem ?? "")
            }
            .alert("Join this family?", isPresented: hasInvitation, presenting: sharing?.invitation) { invitation in
                Button("Join") { Task { await sharing?.join(invitation) } }
                Button("Not now", role: .cancel) {}
            } message: { _ in
                Text("Their routine replaces the one for \(store.routine.dogName) on this phone.")
            }
    }

    @ViewBuilder private var content: some View {
        if let sharing, sharing.isJoining || (sharing.isGuest && store.routine.dog == nil) {
            JoiningView(sharing: sharing)
        } else if store.routine.dog == nil {
            WelcomeView()
        } else if store.me == nil {
            WhoAreYouView()
        } else {
            TabView {
                TodayView()
                    .tabItem { Label("Today", systemImage: "pawprint.fill") }
                HistoryView()
                    .tabItem { Label("History", systemImage: "clock.arrow.circlepath") }
                FamilyView()
                    .tabItem { Label("Family", systemImage: "person.2.fill") }
            }
        }
    }

    private var hasStorageProblem: Binding<Bool> {
        Binding { store.storageProblem != nil } set: { if !$0 { store.storageProblem = nil } }
    }

    private var hasSharingProblem: Binding<Bool> {
        Binding { sharing?.problem != nil } set: { if !$0 { sharing?.problem = nil } }
    }

    private var hasInvitation: Binding<Bool> {
        Binding { sharing?.invitation != nil } set: { if !$0 { sharing?.invitation = nil } }
    }
}

/// Shown between accepting an invitation and the family's routine arriving.
private struct JoiningView: View {
    let sharing: FamilySharing

    var body: some View {
        ContentUnavailableView {
            ProgressView()
                .controlSize(.large)
        } description: {
            Text("Getting your family’s routine from iCloud…")
        } actions: {
            if !sharing.isJoining {
                Button("Check again") { Task { await sharing.refresh() } }
                Button("Set up my own dog instead") { sharing.returnToOwnRoutine() }
            }
        }
    }
}
