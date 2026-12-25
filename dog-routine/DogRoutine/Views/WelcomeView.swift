import RoutineKit
import SwiftUI

/// First launch: name the dog and yourself.
struct WelcomeView: View {
    @Environment(RoutineStore.self) private var store
    @Environment(FamilySharing.self) private var sharing: FamilySharing?
    @State private var dogName = ""
    @State private var mealsPerDay = 2
    @State private var walksPerDay = 3
    @State private var myName = ""

    private var isReady: Bool {
        !dogName.trimmed.isEmpty && !myName.trimmed.isEmpty
    }

    var body: some View {
        Form {
            Section {
                VStack(spacing: 12) {
                    Image(systemName: "pawprint.fill")
                        .font(.system(size: 56))
                        .foregroundStyle(.tint)
                        .accessibilityHidden(true)
                    Text("Dog Routine")
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                    Text("See who last fed or walked your dog, and when.")
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity)
                .listRowBackground(Color.clear)
            }

            Section("Your dog") {
                TextField("Dog’s name", text: $dogName)
                    .accessibilityIdentifier("dogName")
                DailyGoalSteppers(mealsPerDay: $mealsPerDay, walksPerDay: $walksPerDay)
            }

            Section {
                TextField("Your name", text: $myName)
                    .textContentType(.givenName)
                    .accessibilityIdentifier("myName")
            } header: {
                Text("You")
            } footer: {
                Text("What your family calls you. You can add the others next.")
            }

            Section {
                Button {
                    store.setUp(
                        dogNamed: dogName.trimmed, mealsPerDay: mealsPerDay, walksPerDay: walksPerDay,
                        myName: myName.trimmed)
                } label: {
                    Text("Get started")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!isReady)
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
            } footer: {
                if sharing != nil {
                    Text("Does your family already use Dog Routine? Ask them for an invitation and open the link on this phone instead.")
                }
            }
        }
        .textInputAutocapitalization(.words)
        .autocorrectionDisabled()
        .scrollDismissesKeyboard(.interactively)
    }
}

struct DailyGoalSteppers: View {
    @Binding var mealsPerDay: Int
    @Binding var walksPerDay: Int

    var body: some View {
        Stepper("\(CareKind.meal.counted(mealsPerDay)) a day", value: $mealsPerDay, in: 1...6)
        Stepper("\(CareKind.walk.counted(walksPerDay)) a day", value: $walksPerDay, in: 1...8)
    }
}

/// For a phone that has the family's routine but doesn't know whose phone it is.
struct WhoAreYouView: View {
    @Environment(RoutineStore.self) private var store
    @State private var newName = ""

    var body: some View {
        NavigationStack {
            Form {
                if !store.routine.activeMembers.isEmpty {
                    Section {
                        ForEach(store.routine.activeMembers) { member in
                            Button {
                                store.identify(as: member)
                            } label: {
                                Label { Text(member.name) } icon: { Avatar(member: member, size: 30) }
                            }
                            .foregroundStyle(.primary)
                        }
                    } footer: {
                        Text("This decides whose name goes on what you log for \(store.routine.dogName).")
                    }
                }
                Section("Not on the list?") {
                    TextField("Your name", text: $newName)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .onSubmit(addMe)
                    Button("Add me", action: addMe)
                        .disabled(newName.trimmed.isEmpty)
                }
            }
            .navigationTitle("Who are you?")
        }
    }

    private func addMe() {
        guard !newName.trimmed.isEmpty else { return }
        store.identify(as: store.addMember(named: newName.trimmed))
    }
}
