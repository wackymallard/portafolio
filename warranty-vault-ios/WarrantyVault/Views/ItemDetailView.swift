import QuickLook
import SwiftUI
import VaultKit

struct ItemDetailView: View {
    let item: WarrantyItem
    let onAddFromSameReceipt: () -> Void
    let onDelete: () -> Void

    @Environment(VaultStore.self) private var store
    @State private var pages: [Data] = []
    @State private var previewURL: URL?
    @State private var isEditing = false
    @State private var itemToDelete: WarrantyItem?

    var body: some View {
        List {
            Section { CoverageSummary(coverage: item.coverage, today: store.today) }
            receiptSection
            detailsSection
            if !item.notes.isEmpty {
                Section("Notes") { Text(item.notes).textSelection(.enabled) }
            }
            if item.coverage.end.map({ $0 >= store.today }) == true {
                Section {
                    Toggle("Remind me before it ends", isOn: Binding(
                        get: { item.remindersOn }, set: { store.setReminders($0, for: item) }))
                }
            }
            Section {
                Button("Delete Item", role: .destructive) { itemToDelete = item }
            }
        }
        .navigationTitle(item.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("Edit") { isEditing = true } }
        .sheet(isPresented: $isEditing) { ItemEditor(draft: ItemDraft(item), item: item) }
        .quickLookPreview($previewURL)
        .deleteConfirmation(for: $itemToDelete) { _ in onDelete() }
        .task(id: item.pages.map(\.persistentModelID)) { pages = item.pages.map(\.image) }
    }

    private var receiptSection: some View {
        Section("Receipt") {
            if pages.isEmpty {
                Button("Add a Receipt", systemImage: "doc.badge.plus") { isEditing = true }
            } else {
                Button {
                    previewURL = try? ReceiptPDF(itemName: item.name, pages: pages).write()
                } label: {
                    ScrollView(.horizontal) {
                        HStack(spacing: 10) {
                            ForEach(pages, id: \.self) { PageThumbnail(page: $0) }
                        }
                    }
                    .scrollIndicators(.hidden)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("View receipt")

                ShareLink(
                    item: ReceiptPDF(itemName: item.name, pages: pages),
                    preview: SharePreview("\(item.name) receipt", image: Image(systemName: "doc.text"))
                ) {
                    Label("Share Receipt as PDF", systemImage: "square.and.arrow.up")
                }
                Button("Add Another Item from This Receipt", systemImage: "plus", action: onAddFromSameReceipt)
            }
        }
    }

    private var detailsSection: some View {
        Section("Details") {
            LabeledContent("Purchased", value: item.purchaseDay.longFormat)
            if let term = item.term.name { LabeledContent("Warranty", value: term) }
            if !item.store.isEmpty { LabeledContent("Store", value: item.store) }
            if let price = item.price { LabeledContent("Price", value: price.price(in: item.currency)) }
            LabeledContent("Category", value: item.category.title)
            if !item.serialNumber.isEmpty {
                // Selectable, because claim forms always ask for it.
                LabeledContent("Serial number") { Text(item.serialNumber).textSelection(.enabled) }
            }
        }
    }
}

private struct CoverageSummary: View {
    let coverage: Coverage
    let today: CalendarDay

    var body: some View {
        let status = coverage.status(on: today)
        VStack(alignment: .leading, spacing: 10) {
            Text(headline)
                .font(.title.bold())
                .foregroundStyle(status == .covered ? AnyShapeStyle(.primary) : AnyShapeStyle(status.color))
            if let end = coverage.end {
                CoverageBar(fractionLeft: coverage.fractionLeft(on: today), color: status.color)
                    .frame(height: 10)
                Text("\(end < today ? "Ended" : "Ends") \(end.longFormat)")
                    .foregroundStyle(.secondary)
            } else {
                Text("This warranty doesn't end.").foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
    }

    private var headline: String {
        switch coverage.daysLeft(on: today) {
        case nil: "Covered for life"
        case .some(..<0): "Warranty ended"
        case .some: CoverageText.remaining(coverage, on: today)
        }
    }
}
