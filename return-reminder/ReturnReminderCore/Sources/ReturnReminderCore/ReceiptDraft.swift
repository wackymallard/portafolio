import Foundation

/// Where a deadline came from, so the app can say how far to trust it.
public enum DeadlineSource: String, Codable, Sendable {
    /// A "return by" date printed on the receipt.
    case printedDate
    /// A window such as "30 days" printed on the receipt.
    case printedWindow
    /// The store's usual window.
    case store
    /// The fallback window from Settings.
    case standard
    /// Set by hand.
    case custom
}

/// The editable details of a receipt. Changing one field keeps the deadline consistent with the rest.
public struct ReceiptDraft: Equatable, Sendable {
    public enum Alert: Hashable, Sendable {
        case purchaseDateNotFound
        case purchaseDateAmbiguous
        /// The receipt lists several windows and the shortest was used.
        case severalWindows([Int])
        case allSalesFinal
    }

    public private(set) var merchant: String
    public private(set) var purchaseDay: CalendarDay
    public private(set) var deadline: CalendarDay
    public private(set) var source: DeadlineSource
    /// Days from purchase to deadline, or nil when the deadline is a fixed date.
    public private(set) var windowDays: Int?
    public private(set) var alerts: [Alert]
    public var total: Decimal?
    public var currencyCode: String?
    public var note: String

    private let standardWindow: Int

    /// A blank receipt bought today.
    public init(today: CalendarDay, standardWindow: Int) {
        self.init(ParsedReceipt(), today: today, standardWindow: standardWindow)
        alerts = []
    }

    /// Trusts the receipt first, then the store's usual window, then the fallback.
    public init(_ parsed: ParsedReceipt, today: CalendarDay, standardWindow: Int) {
        let purchase = parsed.purchaseDay ?? today
        merchant = parsed.merchant ?? ""
        purchaseDay = purchase
        total = parsed.total
        currencyCode = parsed.currencyCode
        note = ""
        self.standardWindow = standardWindow

        alerts = []
        if parsed.allSalesFinal { alerts.append(.allSalesFinal) }
        if parsed.purchaseDay == nil {
            alerts.append(.purchaseDateNotFound)
        } else if parsed.purchaseDayIsAmbiguous {
            alerts.append(.purchaseDateAmbiguous)
        }

        if let printed = parsed.printedDeadline {
            source = .printedDate
            windowDays = nil
            deadline = printed
        } else if let shortest = parsed.printedWindows.first {
            source = .printedWindow
            windowDays = shortest
            deadline = purchase.adding(days: shortest)
            if parsed.printedWindows.count > 1 { alerts.append(.severalWindows(parsed.printedWindows)) }
        } else {
            let store = StorePolicy.match(merchant)
            source = store == nil ? .standard : .store
            windowDays = store?.days ?? standardWindow
            deadline = purchase.adding(days: store?.days ?? standardWindow)
        }
    }

    /// Reopens a saved receipt for editing.
    public init(merchant: String, purchaseDay: CalendarDay, deadline: CalendarDay, source: DeadlineSource,
                windowDays: Int?, total: Decimal?, currencyCode: String?, note: String, standardWindow: Int) {
        self.merchant = merchant
        self.purchaseDay = purchaseDay
        self.deadline = deadline
        self.source = source
        self.windowDays = windowDays
        self.total = total
        self.currencyCode = currencyCode
        self.note = note
        self.standardWindow = standardWindow
        alerts = []
    }

    /// Renames the merchant. Picks up the new store's usual window unless the deadline
    /// came from the receipt or was set by hand.
    public mutating func setMerchant(_ name: String) {
        guard name != merchant else { return }
        merchant = name
        guard source == .store || source == .standard else { return }
        let store = StorePolicy.match(name)
        source = store == nil ? .standard : .store
        windowDays = store?.days ?? standardWindow
        deadline = purchaseDay.adding(days: store?.days ?? standardWindow)
    }

    /// Moves the purchase date, and the deadline with it when it counts from the purchase.
    public mutating func setPurchaseDay(_ day: CalendarDay) {
        guard day != purchaseDay else { return }
        purchaseDay = day
        alerts.removeAll { $0 == .purchaseDateNotFound || $0 == .purchaseDateAmbiguous }
        if let windowDays {
            deadline = day.adding(days: windowDays)
        } else {
            deadline = max(deadline, day)
        }
    }

    public mutating func setDeadline(_ day: CalendarDay) {
        guard day != deadline else { return }
        deadline = max(day, purchaseDay)
        source = .custom
        windowDays = nil
    }

    public var store: StorePolicy? { StorePolicy.match(merchant) }
}
