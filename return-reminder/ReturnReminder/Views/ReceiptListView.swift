import PhotosUI
import ReturnReminderCore
import SwiftData
import SwiftUI
import VisionKit

struct ReceiptListView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.scenePhase) private var scenePhase
    @Environment(ReminderCenter.self) private var reminders
    @Environment(AppSettings.self) private var settings
    @Query(sort: \Receipt.deadlineKey) private var receipts: [Receipt]

    @State private var path: [Receipt] = []
    @State private var today = CalendarDay(.now)
    @State private var editor: EditorRequest?
    @State private var showsCamera = false
    @State private var showsPhotos = false
    @State private var showsSettings = false
    @State private var scannedImages: [UIImage] = []
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var isReading = false
    @State private var readingFailed = false

    var body: some View {
        NavigationStack(path: $path) {
            content
                .navigationTitle("Returns")
                .navigationDestination(for: Receipt.self) { ReceiptDetailView(receipt: $0, today: today) }
                .toolbar { toolbar }
                .safeAreaInset(edge: .bottom) { captureButton }
        }
        .overlay { if isReading { readingOverlay } }
        .fullScreenCover(isPresented: $showsCamera, onDismiss: readScannedImages) {
            DocumentCamera { scannedImages = $0 }.ignoresSafeArea()
        }
        .photosPicker(isPresented: $showsPhotos, selection: $photoItems, maxSelectionCount: 5, matching: .images)
        .onChange(of: photoItems) { readPhotos() }
        .sheet(item: $editor) { ReceiptEditorView(request: $0, today: today) }
        .sheet(isPresented: $showsSettings) { SettingsView() }
        .alert("That receipt couldn’t be read", isPresented: $readingFailed) {
            Button("Enter Details") { enterManually() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Try again with the receipt flat and well lit, or type in the details.")
        }
        .onChange(of: scenePhase, initial: true) {
            guard scenePhase == .active else { return }
            today = CalendarDay(.now)
            reminders.sync()
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSCalendarDayChanged).receive(on: RunLoop.main)) { _ in
            today = CalendarDay(.now)
        }
        .onChange(of: reminders.receiptToOpen, initial: true) { openTappedReceipt() }
    }

    // MARK: Content

    @ViewBuilder
    private var content: some View {
        if receipts.isEmpty {
            ContentUnavailableView {
                Label("No receipts yet", systemImage: "doc.text.viewfinder")
            } description: {
                Text("Scan a receipt and you’ll get a reminder before the return window closes.")
            }
        } else {
            List {
                if reminders.authorization == .denied { RemindersOffRow() }
                section("Return this week", active.filter { (0...7).contains(daysLeft($0)) })
                section("Later", active.filter { daysLeft($0) > 7 })
                section("Window ended", active.filter { daysLeft($0) < 0 })
                section("Done", receipts.filter { $0.status != .active }.reversed())
            }
        }
    }

    private var active: [Receipt] { receipts.filter { $0.status == .active } }

    private func daysLeft(_ receipt: Receipt) -> Int { today.days(until: receipt.deadline) }

    @ViewBuilder
    private func section(_ title: LocalizedStringKey, _ receipts: [Receipt]) -> some View {
        if !receipts.isEmpty {
            Section(title) {
                ForEach(receipts) { receipt in
                    NavigationLink(value: receipt) { ReceiptRow(receipt: receipt, today: today) }
                        .swipeActions(edge: .leading) {
                            if receipt.status == .active {
                                Button("Returned", systemImage: "checkmark") { markReturned(receipt) }.tint(.green)
                            }
                        }
                        .swipeActions(edge: .trailing) {
                            Button("Delete", systemImage: "trash", role: .destructive) { delete(receipt) }
                        }
                }
            }
        }
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) {
            Button("Settings", systemImage: "gearshape") { showsSettings = true }
        }
        ToolbarItem(placement: .topBarTrailing) {
            Menu("Add", systemImage: "plus") {
                if DocumentCamera.isAvailable {
                    Button("Choose from Photos", systemImage: "photo.on.rectangle") { showsPhotos = true }
                }
                Button("Enter Details", systemImage: "square.and.pencil", action: enterManually)
                #if DEBUG && targetEnvironment(simulator)
                Button("Scan Sample Receipt", systemImage: "doc.text") { read([DemoData.sampleReceipt()]) }
                #endif
            }
        }
    }

    private var captureButton: some View {
        Button {
            if DocumentCamera.isAvailable { showsCamera = true } else { showsPhotos = true }
        } label: {
            Label(DocumentCamera.isAvailable ? "Scan Receipt" : "Choose Receipt Photo",
                  systemImage: DocumentCamera.isAvailable ? "doc.viewfinder" : "photo.on.rectangle")
                .font(.headline)
                .frame(maxWidth: 420)
                .padding(.vertical, 6)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .disabled(isReading)
        .padding(.horizontal)
        .padding(.vertical, 10)
        .frame(maxWidth: .infinity)
        .background(.bar)
    }

    private var readingOverlay: some View {
        ProgressView("Reading receipt…")
            .padding(24)
            .background(.regularMaterial, in: .rect(cornerRadius: 16))
    }

    // MARK: Adding

    private func readScannedImages() {
        let images = scannedImages
        scannedImages = []
        if !images.isEmpty { read(images) }
    }

    private func readPhotos() {
        let items = photoItems
        guard !items.isEmpty else { return }
        photoItems = []
        isReading = true
        Task {
            var images: [UIImage] = []
            for item in items {
                if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                    images.append(image)
                }
            }
            if images.isEmpty {
                isReading = false
                readingFailed = true
            } else {
                read(images)
            }
        }
    }

    private func read(_ images: [UIImage]) {
        isReading = true
        Task {
            defer { isReading = false }
            do {
                let scan = try await ReceiptScanner.read(images)
                let draft = ReceiptDraft(scan.parsed, today: today, standardWindow: settings.standardWindow)
                editor = EditorRequest(draft: draft, pages: scan.pages, receipt: nil)
            } catch {
                readingFailed = true
            }
        }
    }

    private func enterManually() {
        editor = EditorRequest(draft: ReceiptDraft(today: today, standardWindow: settings.standardWindow), pages: [], receipt: nil)
    }

    // MARK: Changing

    private func markReturned(_ receipt: Receipt) {
        withAnimation { receipt.status = .returned }
        try? context.save()
        reminders.sync()
    }

    private func delete(_ receipt: Receipt) {
        withAnimation { context.delete(receipt) }
        try? context.save()
        reminders.sync()
    }

    private func openTappedReceipt() {
        guard let id = reminders.receiptToOpen else { return }
        reminders.receiptToOpen = nil
        if let receipt = receipts.first(where: { $0.id == id }) { path = [receipt] }
    }
}

/// Shown when notifications are blocked, because then the app can't do its one job.
struct RemindersOffRow: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Label("Reminders are off", systemImage: "bell.slash.fill").font(.headline)
                Text("Allow notifications to hear about deadlines before they pass.")
                    .foregroundStyle(.secondary)
                Button("Open Settings") {
                    if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) }
                }
            }
            .padding(.vertical, 4)
        }
    }
}
