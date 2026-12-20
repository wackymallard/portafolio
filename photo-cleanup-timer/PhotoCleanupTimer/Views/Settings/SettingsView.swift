import StoreKit
import SwiftUI

struct SettingsView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(ProgressModel.self) private var progress
    @Environment(SubscriptionStore.self) private var store

    @AppStorage("reminder.enabled") private var remindersEnabled = false
    @AppStorage("reminder.minutesAfterMidnight") private var reminderMinutes = 19 * 60
    @AppStorage(AppConfig.includeVideosKey) private var includeVideos = true
    @AppStorage(AppConfig.debugPaywallKey) private var debugPreviewPaywall = false

    @State private var notificationsDenied = false
    @State private var showingStartOverConfirmation = false
    @State private var showingManageSubscriptions = false
    @State private var showingPaywall = false
    @State private var alertMessage: String?

    private var isMonetizationOn: Bool {
        AppConfig.monetizationPolicy(debugPreviewPaywall: debugPreviewPaywall).isEnabled
    }

    var body: some View {
        NavigationStack {
            Form {
                sessionsSection
                reminderSection
                if isMonetizationOn {
                    subscriptionSection
                }
                progressSection
                aboutSection
                #if DEBUG
                developerSection
                #endif
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .confirmationDialog(
                "Review everything again?",
                isPresented: $showingStartOverConfirmation,
                titleVisibility: .visible
            ) {
                Button("Start Over", role: .destructive) {
                    progress.forgetReviewedPhotos()
                }
            } message: {
                Text("Photos and videos you've already reviewed will show up in sessions again. Your stats and streak are kept.")
            }
            .manageSubscriptionsSheet(isPresented: $showingManageSubscriptions)
            .sheet(isPresented: $showingPaywall) {
                PaywallView()
            }
            .onChange(of: remindersEnabled) { _, isOn in
                Task { await updateReminder(isOn: isOn) }
            }
            .onChange(of: reminderMinutes) { _, _ in
                Task { await updateReminder(isOn: remindersEnabled) }
            }
            .alert(
                alertMessage ?? "",
                isPresented: Binding(
                    get: { alertMessage != nil },
                    set: { if !$0 { alertMessage = nil } }
                )
            ) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    // MARK: Sections

    private var sessionsSection: some View {
        Section {
            Toggle("Include videos", isOn: $includeVideos)
        } header: {
            Text("Sessions")
        } footer: {
            Text(includeVideos
                 ? "Videos are mixed in with your photos. The Videos mode always shows only videos."
                 : "Sessions show photos only, except in the Videos mode.")
        }
    }

    private var reminderSection: some View {
        Section {
            Toggle("Daily reminder", isOn: $remindersEnabled)
            if remindersEnabled {
                DatePicker("Time", selection: reminderTime, displayedComponents: .hourAndMinute)
            }
        } header: {
            Text("Reminder")
        } footer: {
            Text(notificationsDenied
                 ? "Notifications are turned off for Photo Cleanup Timer. You can turn them on in the Settings app."
                 : "A gentle nudge to spend five minutes on your photos and videos.")
        }
    }

    private var subscriptionSection: some View {
        Section("Premium") {
            LabeledContent("Status", value: store.isSubscribed ? "Active" : "Not subscribed")
            if store.isSubscribed {
                Button("Manage Subscription") { showingManageSubscriptions = true }
            } else {
                Button("See Premium") { showingPaywall = true }
            }
            Button("Restore Purchases") {
                Task { await restore() }
            }
        }
    }

    private var progressSection: some View {
        Section {
            Button("Review Everything Again", role: .destructive) {
                showingStartOverConfirmation = true
            }
        } header: {
            Text("Progress")
        } footer: {
            let count = progress.snapshot.reviewedPhotoIDs.count
            Text(count == 1
                 ? "1 item is marked as reviewed and skipped in new sessions."
                 : "\(count.formatted()) items are marked as reviewed and skipped in new sessions.")
        }
    }

    private var aboutSection: some View {
        Section {
            LabeledContent("Version", value: appVersion)
            Link("Privacy Policy", destination: AppConfig.privacyPolicyURL)
        } header: {
            Text("About")
        } footer: {
            Text("Your photos and videos never leave your device. Photo Cleanup Timer doesn't upload, collect or share anything from your library.")
        }
    }

    #if DEBUG
    private var developerSection: some View {
        Section {
            Toggle("Preview paywall", isOn: $debugPreviewPaywall)
        } header: {
            Text("Developer")
        } footer: {
            Text("Debug builds only. Turns on the \(AppConfig.freeSessionCount) free sessions and the paywall so you can test buying with PhotoCleanupTimer.storekit.")
        }
    }
    #endif

    // MARK: Helpers

    private var reminderTime: Binding<Date> {
        Binding(
            get: {
                Calendar.current.date(
                    bySettingHour: reminderMinutes / 60,
                    minute: reminderMinutes % 60,
                    second: 0,
                    of: .now
                ) ?? .now
            },
            set: { newValue in
                let time = Calendar.current.dateComponents([.hour, .minute], from: newValue)
                reminderMinutes = (time.hour ?? 19) * 60 + (time.minute ?? 0)
            }
        )
    }

    private var appVersion: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
        return "\(version) (\(build))"
    }

    private func updateReminder(isOn: Bool) async {
        guard isOn else {
            ReminderScheduler.cancel()
            return
        }
        let granted = await ReminderScheduler.requestPermission()
        notificationsDenied = !granted
        if granted {
            await ReminderScheduler.scheduleDaily(hour: reminderMinutes / 60, minute: reminderMinutes % 60)
        } else {
            remindersEnabled = false
        }
    }

    private func restore() async {
        do {
            try await store.restorePurchases()
            alertMessage = store.isSubscribed
                ? "Your subscription is active."
                : "No active subscription was found for this Apple Account."
        } catch {
            alertMessage = "Couldn't restore purchases. \(error.localizedDescription)"
        }
    }
}
