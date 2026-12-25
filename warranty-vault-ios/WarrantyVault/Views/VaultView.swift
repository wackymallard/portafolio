import SwiftData
import SwiftUI
import VaultKit

struct VaultView: View {
    private struct NewItem: Identifiable {
        let id = UUID()
        var draft = ItemDraft()
        var receipt: ReceiptImport?
    }

    @Environment(VaultStore.self) private var store
    @Environment(\.scenePhase) private var scenePhase
    @Query private var items: [WarrantyItem]
    @State private var path: [WarrantyItem] = []
    @State private var search = ""
    @State private var receiptSource: ReceiptSource?
    @State private var newItem: NewItem?
    @State private var isShowingSettings = false
    @State private var itemToDelete: WarrantyItem?
    /// Deleted after its screen has closed, because that screen can't show an item that's gone.
    @State private var itemToDeleteOnceClosed: WarrantyItem?

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if !items.isEmpty && search.isEmpty { PermissionNotice() }
                ForEach(groups, id: \.status) { status, items in
                    Section(status.title) {
                        ForEach(items) { item in
                            NavigationLink(value: item) { ItemRow(item: item) }
                                .swipeActions {
                                    Button("Delete", systemImage: "trash") { itemToDelete = item }
                                        .tint(.red)
                                }
                        }
                    }
                }
            }
            .overlay {
                if items.isEmpty {
                    emptyState
                } else if groups.isEmpty {
                    ContentUnavailableView.search(text: search)
                }
            }
            .navigationTitle("Warranty Vault")
            .navigationDestination(for: WarrantyItem.self) { item in
                ItemDetailView(item: item) {
                    newItem = NewItem(draft: ItemDraft(sameReceiptAs: item))
                } onDelete: {
                    itemToDeleteOnceClosed = item
                    path = []
                }
                .onDisappear(perform: finishDeleting)
            }
            .searchable(text: $search, prompt: "Search items and receipts")
            .toolbar { toolbar }
            .deleteConfirmation(for: $itemToDelete, onDelete: store.delete)
        }
        .importsReceipt(from: $receiptSource) { newItem = NewItem(receipt: $0) }
        .sheet(item: $newItem) { ItemEditor(draft: $0.draft, receipt: $0.receipt) }
        .sheet(isPresented: $isShowingSettings) { SettingsView() }
        .onChange(of: scenePhase, initial: true) {
            if scenePhase == .active { refresh() }
        }
        .onReceive(
            NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)
        ) { _ in
            refresh()
        }
        .onChange(of: store.itemToOpen, initial: true) {
            guard let item = store.itemToOpen else { return }
            isShowingSettings = false
            path = [item]
            store.itemToOpen = nil
        }
        .alert(
            "Your change wasn't saved",
            isPresented: Binding(get: { store.saveError != nil }, set: { if !$0 { store.saveError = nil } })
        ) {
            Button("OK") {}
        } message: {
            Text(store.saveError ?? "")
        }
    }

    private var groups: [(status: CoverageStatus, items: [WarrantyItem])] {
        let term = search.trimmingCharacters(in: .whitespaces)
        let found = term.isEmpty ? items : items.filter { $0.matches(term) }
        let grouped = Dictionary(grouping: found) { $0.coverage.status(on: store.today) }
        return CoverageStatus.allCases.compactMap { status in
            guard let items = grouped[status] else { return nil }
            let endsFirst = items.sorted { Coverage.endsEarlier($0.coverage, $1.coverage) }
            // Among ended warranties, the most recent is the one someone may still ask about.
            return (status, status == .ended ? endsFirst.reversed() : endsFirst)
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button("Settings", systemImage: "gearshape") { isShowingSettings = true }
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            Button("Scan Receipt", systemImage: "doc.viewfinder") { receiptSource = .camera }
            Menu("Add Another Way", systemImage: "plus") {
                Button("Choose Photo", systemImage: "photo") { receiptSource = .photos }
                Button("Import PDF or Image", systemImage: "folder") { receiptSource = .files }
                Button("Enter by Hand", systemImage: "square.and.pencil") { newItem = NewItem() }
            }
        }
    }

    private var emptyState: some View {
        ContentUnavailableView {
            Label("Your vault is empty", systemImage: "checkmark.shield")
        } description: {
            Text("Scan a receipt to fill in the store, date and price. You'll get a reminder before the warranty ends.")
        } actions: {
            Button("Scan a Receipt") { receiptSource = .camera }
                .buttonStyle(.borderedProminent)
                .tint(.buttonFill)
            Button("Enter by Hand") { newItem = NewItem() }
        }
    }

    private func finishDeleting() {
        guard let item = itemToDeleteOnceClosed else { return }
        itemToDeleteOnceClosed = nil
        store.delete(item)
    }

    private func refresh() {
        Task { await store.refresh() }
    }
}

private struct ItemRow: View {
    let item: WarrantyItem

    @Environment(VaultStore.self) private var store
    @Environment(\.dynamicTypeSize) private var textSize

    var body: some View {
        let coverage = item.coverage
        let status = coverage.status(on: store.today)
        HStack(alignment: .top, spacing: 14) {
            if !textSize.isAccessibilitySize {
                Image(systemName: item.category.symbol)
                    .font(.title3)
                    .foregroundStyle(status == .ended ? AnyShapeStyle(.secondary) : AnyShapeStyle(.tint))
                    .frame(width: 30)
                    .padding(.top, 2)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(item.name)
                    .font(.headline)
                    .foregroundStyle(status == .ended ? .secondary : .primary)
                Text(summary(coverage))
                    .font(.subheadline)
                    .foregroundStyle(status == .endingSoon ? status.color : .secondary)
                if status != .ended && coverage.end != nil {
                    CoverageBar(fractionLeft: coverage.fractionLeft(on: store.today), color: status.color)
                        .frame(height: 5)
                        .padding(.top, 4)
                }
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }

    private func summary(_ coverage: Coverage) -> String {
        guard let end = coverage.end else { return "Lifetime warranty" }
        if end < store.today { return "Ended \(end.shortFormat)" }
        return "\(CoverageText.remaining(coverage, on: store.today)) · Ends \(end.shortFormat)"
    }
}

/// Shown when iOS won't deliver reminders, because without them the app can't do its job.
private struct PermissionNotice: View {
    @Environment(VaultStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        switch store.permission {
        case .denied:
            notice("Notifications are turned off, so you won't hear when a warranty is about to end.") {
                Button("Open Settings") {
                    openURL(URL(string: UIApplication.openNotificationSettingsURLString)!)
                }
            }
        case .notDetermined:
            notice("Allow notifications to hear when a warranty is about to end.") {
                Button("Turn On Reminders") {
                    Task { await store.requestPermissionIfNeeded() }
                }
            }
        default:
            EmptyView()
        }
    }

    private func notice(_ message: String, @ViewBuilder action: () -> some View) -> some View {
        Section {
            Label(message, systemImage: "bell.slash")
            action()
        }
    }
}

extension View {
    func deleteConfirmation(for item: Binding<WarrantyItem?>, onDelete: @escaping (WarrantyItem) -> Void) -> some View {
        alert(
            "Delete this item?",
            isPresented: Binding(get: { item.wrappedValue != nil }, set: { if !$0 { item.wrappedValue = nil } }),
            presenting: item.wrappedValue
        ) { item in
            Button("Delete", role: .destructive) { onDelete(item) }
            Button("Cancel", role: .cancel) {}
        } message: { item in
            Text("\(item.name) and its receipt will be deleted from this iPhone. This can't be undone.")
        }
    }
}
