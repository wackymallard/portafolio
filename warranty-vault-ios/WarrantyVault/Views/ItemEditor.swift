import SwiftUI
import VaultKit

/// The form for a new item or an existing one. If it's given a receipt, it reads it and
/// fills in what it can for the owner to check.
struct ItemEditor: View {
    private enum ReadingStatus: Equatable {
        case idle, working, filledIn, missingDate, foundNothing, noImage
    }

    private let item: WarrantyItem?

    @Environment(VaultStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft: ItemDraft
    @State private var priceText: String
    @State private var receipt: ReceiptImport?
    @State private var receiptSource: ReceiptSource?
    @State private var status: ReadingStatus
    @State private var suggestions: [ReceiptReading.Item] = []
    @State private var isConfirmingDiscard = false
    @State private var hasChanges: Bool
    @FocusState private var nameIsFocused: Bool

    init(draft: ItemDraft, item: WarrantyItem? = nil, receipt: ReceiptImport? = nil) {
        self.item = item
        _draft = State(initialValue: draft)
        _priceText = State(initialValue: draft.details.price?.editable ?? "")
        _receipt = State(initialValue: receipt)
        _status = State(initialValue: receipt == nil ? .idle : .working)
        _hasChanges = State(initialValue: receipt != nil)
    }

    private var name: String { draft.details.name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                receiptSection
                Section("Item") {
                    TextField("Name", text: $draft.details.name)
                        .focused($nameIsFocused)
                    if !otherSuggestions.isEmpty { suggestionRow }
                }
                WarrantySection(details: $draft.details, today: store.today)
                detailsSection
                Section("Notes") {
                    TextField("Order number, how to claim, where the box is", text: $draft.details.notes, axis: .vertical)
                        .lineLimit(3...)
                }
            }
            .navigationTitle(item == nil ? "New Item" : "Edit Item")
            .navigationBarTitleDisplayMode(.inline)
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if hasChanges { isConfirmingDiscard = true } else { dismiss() }
                    }
                    .confirmationDialog("Discard this item?", isPresented: $isConfirmingDiscard) {
                        Button(item == nil ? "Discard Item" : "Discard Changes", role: .destructive) { dismiss() }
                        Button("Keep Editing", role: .cancel) {}
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save", action: save).disabled(name.isEmpty || status == .working)
                }
            }
        }
        .interactiveDismissDisabled(hasChanges)
        .importsReceipt(from: $receiptSource) { receipt = $0 }
        .task(id: receipt?.id) { await readReceipt() }
        .onChange(of: draft.details) { hasChanges = true }
        .onChange(of: priceText) { hasChanges = true }
        .onAppear(perform: prepare)
    }

    // MARK: Receipt

    private var receiptSection: some View {
        Section {
            if !draft.pages.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 10) {
                        ForEach(draft.pages) { page in
                            PageThumbnail(page: page.image)
                                .overlay(alignment: .topTrailing) { removeButton(for: page) }
                        }
                    }
                }
                .scrollIndicators(.hidden)
            }
            switch status {
            case .idle: EmptyView()
            case .working:
                HStack(spacing: 10) {
                    ProgressView()
                    Text("Reading the receipt…")
                    Spacer()
                    // A photo that is still in iCloud can take very long on a bad connection.
                    Button("Stop", action: stopReading)
                        .buttonStyle(.borderless)
                }
            case .filledIn:
                Label("Filled in from the receipt. Check the details before you save.", systemImage: "checkmark.circle")
            case .missingDate:
                Label("No purchase date found on the receipt. Check the date below.", systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.endingSoon)
            case .foundNothing:
                Label("Nothing could be read from this receipt. Fill in the details below.", systemImage: "text.badge.xmark")
            case .noImage:
                Label("That file couldn't be opened. Try another one.", systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.endingSoon)
            }
            Menu {
                Button("Scan Receipt", systemImage: "doc.viewfinder") { receiptSource = .camera }
                Button("Choose Photo", systemImage: "photo") { receiptSource = .photos }
                Button("Import PDF or Image", systemImage: "folder") { receiptSource = .files }
            } label: {
                Label(draft.pages.isEmpty ? "Add Receipt" : "Add Pages", systemImage: "plus")
            }
            .disabled(status == .working)
        } header: {
            Text("Receipt")
        }
    }

    private func removeButton(for page: ItemDraft.Page) -> some View {
        Button("Remove page", systemImage: "xmark.circle.fill") {
            draft.pages.removeAll { $0.id == page.id }
            if draft.pages.isEmpty {
                draft.receiptText = ""
                suggestions = []
                status = .idle
            }
            hasChanges = true
        }
        .labelStyle(.iconOnly)
        .buttonStyle(.plain)
        .font(.title3)
        .symbolRenderingMode(.palette)
        .foregroundStyle(.white, .black.opacity(0.6))
        .frame(minWidth: 44, minHeight: 44, alignment: .topTrailing)
        .contentShape(.rect)
    }

    private func readReceipt() async {
        guard let receipt else { return }
        status = .working
        let images = await receipt.loadPages()
        guard !Task.isCancelled else { return }
        guard !images.isEmpty else {
            status = .noImage
            return
        }
        draft.pages += images.map { ItemDraft.Page(image: $0) }

        let rows = await ReceiptReader.rows(in: images)
        guard !Task.isCancelled else { return }
        draft.receiptText = ([draft.receiptText] + rows.map(\.text)).filter { !$0.isEmpty }.joined(separator: "\n")
        let reading = ReceiptParser.current(today: store.today).read(rows)
        draft.details.price = Price.parse(priceText)
        withAnimation {
            draft.details.fillBlanks(from: reading)
            priceText = draft.details.price?.editable ?? priceText
            suggestions += reading.items.filter { !suggestions.contains($0) }
            status =
                if reading == ReceiptReading() {
                    .foundNothing
                } else if draft.details.purchaseDay == nil {
                    .missingDate
                } else {
                    .filledIn
                }
        }
        self.receipt = nil
    }

    /// Clearing the receipt cancels the task that is reading it. Pages already loaded stay.
    private func stopReading() {
        receipt = nil
        status = .idle
    }

    // MARK: Fields

    private var otherSuggestions: [ReceiptReading.Item] {
        suggestions.filter { $0.name != draft.details.name }
    }

    private var suggestionRow: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(otherSuggestions, id: \.self) { suggestion in
                    Button("\(suggestion.name) · \(suggestion.price.price(in: draft.details.currency))") {
                        draft.details.name = suggestion.name
                        draft.details.category = ItemCategory.guess(from: suggestion.name) ?? draft.details.category
                        priceText = suggestion.price.editable
                    }
                    .buttonStyle(.bordered)
                    .buttonBorderShape(.capsule)
                    .font(.subheadline)
                }
            }
        }
        .scrollIndicators(.hidden)
    }

    private var detailsSection: some View {
        Section("Details") {
            LabeledContent("Store") {
                TextField("Optional", text: $draft.details.store)
                    .multilineTextAlignment(.trailing)
            }
            LabeledContent("Price") {
                HStack {
                    TextField("Optional", text: $priceText)
                        .keyboardType(.decimalPad)
                        .multilineTextAlignment(.trailing)
                    Picker("Currency", selection: currency) {
                        ForEach(currencies, id: \.self) { Text($0) }
                    }
                    .labelsHidden()
                    .fixedSize()
                }
            }
            LabeledContent("Serial number") {
                TextField("Optional", text: $draft.details.serialNumber)
                    .multilineTextAlignment(.trailing)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.characters)
            }
            Picker("Category", selection: category) {
                ForEach(ItemCategory.allCases, id: \.self) { Text($0.title) }
            }
        }
    }

    private var category: Binding<ItemCategory> {
        Binding { draft.details.category ?? .other } set: { draft.details.category = $0 }
    }

    private var currency: Binding<String> {
        Binding { draft.details.currency ?? AppSettings.currency } set: { draft.details.currency = $0 }
    }

    private var currencies: [String] {
        Set(["USD", "EUR", "GBP", "MXN", "CAD", AppSettings.currency, currency.wrappedValue]).sorted()
    }

    // MARK: Actions

    private func prepare() {
        if !draft.receiptText.isEmpty {
            suggestions = ReceiptParser.current(today: store.today).read(text: draft.receiptText).items
        }
        if item == nil, receipt == nil { nameIsFocused = true }
    }

    private func save() {
        draft.details.name = name
        draft.details.price = Price.parse(priceText)
        draft.details.currency = currency.wrappedValue
        store.save(draft, to: item)
        dismiss()
    }
}

/// When it was bought and how long it's covered, with the resulting end date.
private struct WarrantySection: View {
    @Binding var details: ItemDetails
    let today: CalendarDay

    private enum Choice: Hashable {
        case preset(WarrantyTerm), otherLength, endDate
    }

    private static let presets: [WarrantyTerm] = [
        .length(90, .day), .length(6, .month), .length(1, .year), .length(2, .year), .length(3, .year),
        .length(5, .year), .length(10, .year), .lifetime,
    ]

    /// Stays on once chosen, so stepping through "1 year" doesn't jump back to the preset.
    @State private var isOtherLength = false

    private var term: WarrantyTerm { details.term ?? .standard }
    private var purchaseDay: CalendarDay { details.purchaseDay ?? today }

    var body: some View {
        Section {
            DatePicker("Purchased", selection: purchaseDate, in: ...today.date(), displayedComponents: .date)
            Picker("Warranty", selection: choice) {
                ForEach(Self.presets, id: \.self) { Text($0.name ?? "").tag(Choice.preset($0)) }
                Divider()
                Text("Other length").tag(Choice.otherLength)
                Text("Until a date").tag(Choice.endDate)
            }
            switch choice.wrappedValue {
            case .otherLength:
                Stepper(term.name ?? "", value: length.value, in: 1...999)
                Picker("Unit", selection: length.unit) {
                    ForEach(TimeUnit.allCases, id: \.self) { Text($0.rawValue.capitalized + "s") }
                }
                .pickerStyle(.segmented)
            case .endDate:
                DatePicker("Ends", selection: endDate, in: purchaseDay.date()..., displayedComponents: .date)
            case .preset:
                EmptyView()
            }
        } header: {
            Text("Warranty")
        } footer: {
            Text(summary)
        }
    }

    private var summary: String {
        guard let end = term.end(from: purchaseDay) else { return "Covered for life." }
        return end < today ? "This warranty ended \(end.longFormat)." : "Covered until \(end.longFormat)."
    }

    private var choice: Binding<Choice> {
        Binding {
            if case .until = term { return .endDate }
            return isOtherLength || !Self.presets.contains(term) ? .otherLength : .preset(term)
        } set: { choice in
            isOtherLength = choice == .otherLength
            switch choice {
            case .preset(let term):
                details.term = term
            case .otherLength:
                // Start from the current length if there is one.
                if case .length = term { details.term = term } else { details.term = .standard }
            case .endDate:
                details.term = .until(term.end(from: purchaseDay) ?? purchaseDay.adding(1, .year))
            }
        }
    }

    private var length: (value: Binding<Int>, unit: Binding<TimeUnit>) {
        guard case .length(let value, let unit) = term else { return (.constant(1), .constant(.year)) }
        return (
            Binding { value } set: { details.term = .length($0, unit) },
            Binding { unit } set: { details.term = .length(value, $0) }
        )
    }

    private var purchaseDate: Binding<Date> {
        Binding { purchaseDay.date() } set: { details.purchaseDay = CalendarDay($0) }
    }

    private var endDate: Binding<Date> {
        Binding { (term.end(from: purchaseDay) ?? purchaseDay).date() } set: { details.term = .until(CalendarDay($0)) }
    }
}
