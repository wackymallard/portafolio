import Observation
import StoreKit

/// The $9.99/year subscription, using StoreKit 2.
///
/// Only matters once `AppConfig.isMonetizationEnabled` is on (or the debug
/// "Preview paywall" switch is). Until then it just sits idle.
@MainActor
@Observable
final class SubscriptionStore {
    enum PurchaseOutcome {
        case purchased
        case pending
        case cancelled
    }

    enum StoreError: LocalizedError {
        case productUnavailable
        case failedVerification

        var errorDescription: String? {
            switch self {
            case .productUnavailable: return "The subscription isn't available right now."
            case .failedVerification: return "The App Store couldn't verify this purchase."
            }
        }
    }

    private(set) var product: Product?
    private(set) var isSubscribed = false
    private(set) var isEligibleForIntroOffer = false
    private(set) var isLoadingProduct = false
    private(set) var productLoadFailed = false

    @ObservationIgnored private var updatesTask: Task<Void, Never>?

    init() {
        // Renewals, refunds, Ask to Buy approvals and purchases made on other
        // devices arrive here while the app runs.
        updatesTask = Task { [weak self] in
            for await update in Transaction.updates {
                guard let self else { return }
                if case .verified(let transaction) = update {
                    await transaction.finish()
                }
                await self.refreshEntitlements()
            }
        }
    }

    func loadProduct() async {
        guard product == nil, !isLoadingProduct else { return }
        isLoadingProduct = true
        productLoadFailed = false
        defer { isLoadingProduct = false }

        do {
            let products = try await Product.products(for: [AppConfig.yearlySubscriptionID])
            product = products.first
            if let subscription = product?.subscription {
                isEligibleForIntroOffer = await subscription.isEligibleForIntroOffer
            }
            productLoadFailed = product == nil
        } catch {
            productLoadFailed = true
        }
    }

    func refreshEntitlements() async {
        var active = false
        for await result in Transaction.currentEntitlements {
            guard case .verified(let transaction) = result else { continue }
            if transaction.productID == AppConfig.yearlySubscriptionID, transaction.revocationDate == nil {
                active = true
            }
        }
        isSubscribed = active
    }

    func purchase() async throws -> PurchaseOutcome {
        guard let product else { throw StoreError.productUnavailable }
        let result = try await product.purchase()
        switch result {
        case .success(let verification):
            guard case .verified(let transaction) = verification else {
                throw StoreError.failedVerification
            }
            await transaction.finish()
            await refreshEntitlements()
            return .purchased
        case .pending:
            return .pending
        case .userCancelled:
            return .cancelled
        @unknown default:
            return .cancelled
        }
    }

    func restorePurchases() async throws {
        try await AppStore.sync()
        await refreshEntitlements()
    }

    // MARK: Text for the paywall

    /// "$9.99 per year"
    var priceText: String? {
        guard let product else { return nil }
        guard let period = product.subscription?.subscriptionPeriod else { return product.displayPrice }
        return "\(product.displayPrice) per \(period.perUnitDescription)"
    }

    /// "$0.83" for a yearly plan, so the paywall can say "about $0.83 a month".
    var monthlyEquivalentText: String? {
        guard let product,
              let period = product.subscription?.subscriptionPeriod,
              period.unit == .year
        else { return nil }
        let monthly = product.price / Decimal(12 * period.value)
        return monthly.formatted(product.priceFormatStyle)
    }

    /// "1 week free", if the user can still get the free trial.
    var freeTrialText: String? {
        guard isEligibleForIntroOffer,
              let offer = product?.subscription?.introductoryOffer,
              offer.paymentMode == .freeTrial
        else { return nil }
        return "\(offer.period.lengthDescription) free"
    }
}

extension Product.SubscriptionPeriod {
    /// "1 week", "3 months", "1 year"
    var lengthDescription: String {
        "\(value) \(unitName(plural: value != 1))"
    }

    /// "year" for a one-year period, "2 years" otherwise.
    var perUnitDescription: String {
        value == 1 ? unitName(plural: false) : lengthDescription
    }

    private func unitName(plural: Bool) -> String {
        let singular: String
        switch unit {
        case .day: singular = "day"
        case .week: singular = "week"
        case .month: singular = "month"
        case .year: singular = "year"
        default: singular = "period"
        }
        return plural ? singular + "s" : singular
    }
}
