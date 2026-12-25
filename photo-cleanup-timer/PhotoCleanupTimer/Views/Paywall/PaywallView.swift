import StoreKit
import SwiftUI

/// Offers the $9.99/year subscription once the free sessions are used up.
///
/// Includes what App Review expects for auto-renewing subscriptions: price
/// and period, renewal terms, Restore, and links to the terms and privacy policy.
struct PaywallView: View {
    @Environment(SubscriptionStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    @State private var isPurchasing = false
    @State private var alertMessage: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 32) {
                    hero
                    features
                    pricing
                }
                .padding(24)
            }
            .safeAreaInset(edge: .bottom) { purchaseBar }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Not Now") { dismiss() }
                }
            }
            .task { await store.loadProduct() }
            .onChange(of: store.isSubscribed) { _, isSubscribed in
                if isSubscribed { dismiss() }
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

    // MARK: Pieces

    private var hero: some View {
        VStack(spacing: 12) {
            Image(systemName: "timer")
                .font(.system(size: 52, weight: .semibold))
                .foregroundStyle(.tint)
            Text("Keep cleaning, five minutes at a time")
                .font(.title.bold())
                .multilineTextAlignment(.center)
            Text("Subscribe for unlimited sessions and keep your photos and videos tidy all year.")
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
    }

    private var features: some View {
        VStack(alignment: .leading, spacing: 18) {
            FeatureRow(systemImage: "infinity", title: "Unlimited sessions", detail: "Clean up as often as you like.")
            FeatureRow(systemImage: "square.stack.3d.up", title: "Every way to review", detail: "Oldest first, this week years ago, random throwbacks, screenshots and videos.")
            FeatureRow(systemImage: "flame", title: "Streaks and reminders", detail: "A tiny daily habit that adds up.")
            FeatureRow(systemImage: "lock.shield", title: "Private by design", detail: "Your photos and videos never leave your device.")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var pricing: some View {
        if let priceText = store.priceText {
            VStack(spacing: 6) {
                if let trial = store.freeTrialText {
                    Text("\(trial), then")
                        .font(.headline)
                        .foregroundStyle(.tint)
                }
                Text(priceText)
                    .font(.title2.bold())
                if let monthly = store.monthlyEquivalentText {
                    Text("That's about \(monthly) a month.")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
        } else if store.productLoadFailed {
            VStack(spacing: 10) {
                Text("The App Store isn't responding right now.")
                    .foregroundStyle(.secondary)
                Button("Try Again") {
                    Task { await store.loadProduct() }
                }
            }
        } else {
            ProgressView()
        }
    }

    private var purchaseBar: some View {
        VStack(spacing: 12) {
            Button {
                Task { await purchase() }
            } label: {
                Group {
                    if isPurchasing {
                        ProgressView().tint(.white)
                    } else {
                        Text(store.freeTrialText == nil ? "Subscribe" : "Start Free Trial")
                            .font(.headline)
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .disabled(store.product == nil || isPurchasing)

            HStack(spacing: 18) {
                Button("Restore") {
                    Task { await restore() }
                }
                Link("Terms of Use", destination: AppConfig.termsOfUseURL)
                Link("Privacy Policy", destination: AppConfig.privacyPolicyURL)
            }
            .font(.footnote)

            Text(renewalTerms)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .padding()
        .background(.bar)
    }

    private var renewalTerms: String {
        let price = store.priceText ?? "the yearly price"
        let start = store.freeTrialText == nil ? "" : "After the free trial, "
        return "\(start)the subscription renews automatically at \(price) unless you cancel at least 24 hours before the end of the current period. Payment is charged to your Apple Account. Manage or cancel any time in your App Store account settings."
    }

    // MARK: Actions

    private func purchase() async {
        isPurchasing = true
        defer { isPurchasing = false }
        do {
            switch try await store.purchase() {
            case .purchased:
                dismiss()
            case .pending:
                alertMessage = "Your purchase is waiting for approval. Premium unlocks as soon as it's approved."
            case .cancelled:
                break
            }
        } catch {
            alertMessage = "The purchase didn't go through. \(error.localizedDescription)"
        }
    }

    private func restore() async {
        do {
            try await store.restorePurchases()
            alertMessage = store.isSubscribed
                ? "Your subscription is active again."
                : "No active subscription was found for this Apple Account."
        } catch {
            alertMessage = "Couldn't restore purchases. \(error.localizedDescription)"
        }
    }
}

private struct FeatureRow: View {
    let systemImage: String
    let title: String
    let detail: String

    var body: some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: systemImage)
                .font(.title3.weight(.semibold))
                .foregroundStyle(.tint)
                .frame(width: 32)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(detail)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}
