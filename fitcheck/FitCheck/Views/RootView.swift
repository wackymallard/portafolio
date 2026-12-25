import FitKit
import SwiftUI

struct RootView: View {
    @Environment(HouseholdStore.self) private var store
    @AppStorage("lengthUnit") private var unit = LengthUnit.forRegion

    var body: some View {
        @Bindable var store = store
        TabView {
            PieceListView()
                .tabItem { Label("Furniture", systemImage: "sofa.fill") }
            HomeView(unit: $unit)
                .tabItem { Label("My Home", systemImage: "house.fill") }
        }
        .environment(\.lengthUnit, unit)
        .alert("Saved measurements", isPresented: Binding(isPresent: $store.problem)) {
            Button("OK") {}
        } message: {
            Text(store.problem ?? "")
        }
    }
}

extension Binding where Value == Bool {
    /// True while there's a value. Setting it to false clears the value.
    init<Wrapped: Sendable>(isPresent optional: Binding<Wrapped?>) {
        self.init(
            get: { optional.wrappedValue != nil },
            set: { if !$0 { optional.wrappedValue = nil } }
        )
    }
}
