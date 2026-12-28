import EventKit
import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    /// Times drop off the list as they get too close, even while the app stays open.
    private let everyMinute = Timer.publish(every: 60, on: .main, in: .common).autoconnect()

    var body: some View {
        Group {
            switch model.access {
            case .notAsked: WelcomeView()
            case .denied: NoAccessView()
            case .granted: OpeningsView()
            }
        }
        .onChange(of: scenePhase, initial: true) {
            if scenePhase == .active { refresh() }
        }
        .onReceive(everyMinute) { _ in refresh() }
        .onReceive(
            NotificationCenter.default.publisher(for: .EKEventStoreChanged).receive(on: RunLoop.main)
        ) { _ in
            refresh()
        }
    }

    private func refresh() {
        Task { await model.refresh() }
    }
}

private struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @State private var isAsking = false

    var body: some View {
        IntroPage(
            symbol: "calendar.badge.clock",
            title: "Text people your open times",
            text: "Open Slots checks your calendar, finds the gaps, and writes the message for you."
        ) {
            VStack(alignment: .leading, spacing: 16) {
                Label("Works with everything in the iPhone Calendar app, such as Google and Outlook accounts", systemImage: "calendar")
                Label("You choose the times and send the message yourself", systemImage: "hand.tap")
                Label("Your calendar never leaves this iPhone", systemImage: "lock")
            }
        } action: {
            Button("Continue") {
                isAsking = true
                Task {
                    await model.connect()
                    isAsking = false
                }
            }
            .disabled(isAsking)
        }
    }
}

private struct NoAccessView: View {
    @Environment(\.openURL) private var openURL

    var body: some View {
        IntroPage(
            symbol: "calendar.badge.exclamationmark",
            title: "Open Slots can't see your calendar",
            text: "To find your open times, it needs to know when you're busy. In Settings, tap Calendars and choose Full Access."
        ) {
            EmptyView()
        } action: {
            Button("Open Settings") {
                openURL(URL(string: UIApplication.openSettingsURLString)!)
            }
        }
    }
}

private struct IntroPage<Details: View, Action: View>: View {
    let symbol: String
    let title: String
    let text: String
    @ViewBuilder let details: Details
    @ViewBuilder let action: Action

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image(systemName: symbol)
                    .font(.system(size: 52))
                    .foregroundStyle(.tint)
                    .accessibilityHidden(true)
                Text(title)
                    .font(.largeTitle.bold())
                    .accessibilityAddTraits(.isHeader)
                Text(text)
                    .font(.title3)
                    .foregroundStyle(.secondary)
                details
                    .padding(.top, 12)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 28)
            .padding(.vertical, 56)
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom) {
            action
                .buttonStyle(FilledButtonStyle())
                .padding(.horizontal, 28)
                .padding(.vertical, 12)
        }
    }
}
