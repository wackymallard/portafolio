import PhotoCleanupCore
import SwiftUI
import UIKit

/// The main screen: streak, the start button, review modes and lifetime stats.
struct HomeView: View {
    @Environment(ProgressModel.self) private var progress
    @Environment(PhotoLibraryService.self) private var library
    @Environment(SubscriptionStore.self) private var store

    @AppStorage("reviewMode") private var mode: ReviewMode = .oldestFirst
    @AppStorage(AppConfig.debugPaywallKey) private var debugPreviewPaywall = false

    @State private var activeSession: SessionLaunch?
    @State private var showingPaywall = false
    @State private var showingSettings = false

    private var access: SessionAccess {
        AppConfig.monetizationPolicy(debugPreviewPaywall: debugPreviewPaywall)
            .access(isSubscribed: store.isSubscribed, sessionsCompleted: progress.snapshot.sessionsCompleted)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 28) {
                    StreakHeader(
                        streak: progress.currentStreak(),
                        longestStreak: progress.snapshot.longestStreak
                    )
                    startCard
                    VStack(alignment: .leading, spacing: 12) {
                        Text("What to review")
                            .font(.headline)
                        ModePicker(selection: $mode)
                    }
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Your progress")
                            .font(.headline)
                        StatsGrid(snapshot: progress.snapshot)
                    }
                    if library.isLimited {
                        LimitedAccessNote()
                    }
                }
                .padding()
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Photo Cleanup")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showingSettings = true
                    } label: {
                        Image(systemName: "gearshape")
                    }
                    .accessibilityLabel("Settings")
                }
            }
        }
        .fullScreenCover(item: $activeSession) { launch in
            SessionView(mode: launch.mode)
        }
        .sheet(isPresented: $showingPaywall) {
            PaywallView()
        }
        .sheet(isPresented: $showingSettings) {
            SettingsView()
        }
    }

    private var startCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            Label("5-minute session", systemImage: "timer")
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(.secondary)
            Text(mode.title)
                .font(.title2.bold())
            Button(action: startSession) {
                Label(
                    access.canStartSession ? "Start Cleaning" : "Unlock Unlimited Sessions",
                    systemImage: access.canStartSession ? "play.fill" : "lock.fill"
                )
                .font(.headline)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)

            if case .freeSessions(let remaining) = access {
                Text(remaining == 1 ? "1 free session left" : "\(remaining) free sessions left")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    private func startSession() {
        if access.canStartSession {
            activeSession = SessionLaunch(mode: mode)
        } else {
            showingPaywall = true
        }
    }
}

/// Identifies one launch of the session screen.
struct SessionLaunch: Identifiable {
    let id = UUID()
    let mode: ReviewMode
}

private struct StreakHeader: View {
    let streak: Int
    let longestStreak: Int

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: "flame.fill")
                .font(.system(size: 34))
                .foregroundStyle(streak > 0 ? Color.orange : Color.secondary)
            VStack(alignment: .leading, spacing: 2) {
                Text(streak == 1 ? "1-day streak" : "\(streak)-day streak")
                    .font(.title3.bold())
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var subtitle: String {
        if streak == 0 {
            return "Five minutes today starts a new streak."
        }
        if longestStreak > streak {
            return "Your best is \(longestStreak) days."
        }
        return "Come back tomorrow to keep it going."
    }
}

private struct ModePicker: View {
    @Binding var selection: ReviewMode

    var body: some View {
        VStack(spacing: 10) {
            ForEach(ReviewMode.allCases) { mode in
                let isSelected = selection == mode
                Button {
                    selection = mode
                } label: {
                    HStack(spacing: 14) {
                        Image(systemName: mode.symbolName)
                            .font(.title3)
                            .foregroundStyle(Color.accentColor)
                            .frame(width: 32)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(mode.title)
                                .font(.body.weight(.semibold))
                                .foregroundStyle(.primary)
                            Text(mode.subtitle)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                        Spacer(minLength: 8)
                        Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                            .font(.title3)
                            .foregroundStyle(isSelected ? Color.accentColor : Color.secondary)
                    }
                    .padding(14)
                    .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(isSelected ? Color.accentColor : Color.clear, lineWidth: 2)
                    }
                    .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(isSelected ? .isSelected : [])
            }
        }
    }
}

private struct StatsGrid: View {
    let snapshot: ProgressSnapshot

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            StatTile(value: snapshot.photosReviewed.formatted(), label: "Photos reviewed", systemImage: "photo.stack")
            StatTile(value: snapshot.photosDeleted.formatted(), label: "Photos deleted", systemImage: "trash")
            StatTile(
                value: ByteCountFormatter.string(fromByteCount: snapshot.bytesCleared, countStyle: .file),
                label: "Space cleared",
                systemImage: "internaldrive"
            )
            StatTile(value: timeSpent, label: "Time spent", systemImage: "clock")
        }
    }

    private var timeSpent: String {
        let minutes = Int((snapshot.secondsSpent / 60).rounded())
        if minutes < 60 {
            return "\(minutes) min"
        }
        return "\(minutes / 60) h \(minutes % 60) min"
    }
}

private struct StatTile: View {
    let value: String
    let label: String
    let systemImage: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Image(systemName: systemImage)
                .font(.headline)
                .foregroundStyle(.tint)
            Text(value)
                .font(.title2.bold())
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(label)
                .font(.footnote)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// Shown when the user only shared some photos with the app.
private struct LimitedAccessNote: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Only some photos are shared", systemImage: "photo.badge.checkmark")
                .font(.subheadline.weight(.semibold))
            Text("Sessions only include the photos you chose. To review your whole library, allow Full Access in Settings.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            Button("Open Settings") {
                if let url = URL(string: UIApplication.openSettingsURLString) {
                    openURL(url)
                }
            }
            .font(.footnote.weight(.semibold))
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}
