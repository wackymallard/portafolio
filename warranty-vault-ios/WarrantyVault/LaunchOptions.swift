import SwiftUI
import VaultKit

/// Switches used by the UI tests. Release builds ignore them.
@MainActor
enum LaunchOptions {
    nonisolated static var usesTemporaryData: Bool { has("-temporaryData") }
    /// Nil follows the phone's setting.
    nonisolated static var colorScheme: ColorScheme? { has("-dark") ? .dark : nil }
    nonisolated static var scansPDF: Bool { has("-scanPDF") }
    nonisolated static var scanNeverLoads: Bool { has("-scanNeverLoads") }

    private nonisolated static func has(_ flag: String) -> Bool {
        #if DEBUG
            ProcessInfo.processInfo.arguments.contains(flag)
        #else
            false
        #endif
    }

    #if DEBUG
        static func addSampleItems(to store: VaultStore) {
            guard usesTemporaryData else { return }
            if has("-endsTomorrow") {
                store.addSample("Air fryer", .appliances, from: "Northgate", boughtDaysAgo: 89, .length(90, .day), price: 119)
            }
            if has("-sampleVault") {
                store.addSample(
                    "Sony WH-1000XM5", .electronics, from: "Northgate Electronics", boughtDaysAgo: 353,
                    .length(1, .year), price: 348, serial: "5021873DE", withReceipt: true)
                store.addSample("Air fryer", .appliances, from: "Marlow Home", boughtDaysAgo: 62, .length(90, .day), price: 119)
                store.addSample("Cordless drill", .tools, from: "Bridge Hardware", boughtDaysAgo: 700, .length(3, .year), price: 129)
                store.addSample("Robot vacuum", .appliances, from: "Marlow Home", boughtDaysAgo: 190, .length(2, .year), price: 499)
                store.addSample("65-inch OLED TV", .electronics, from: "Northgate Electronics", boughtDaysAgo: 40, .length(5, .year), price: 1899)
                store.addSample("Cast iron skillet", .other, from: "Marlow Home", boughtDaysAgo: 900, .lifetime, price: 45)
                store.addSample("Office chair", .furniture, from: "Desk & Co.", boughtDaysAgo: 800, .length(2, .year), price: 260)
            }
        }
    #endif
}

#if DEBUG
    extension VaultStore {
        fileprivate func addSample(
            _ name: String, _ category: ItemCategory, from store: String, boughtDaysAgo: Int, _ term: WarrantyTerm,
            price: Decimal, serial: String = "", withReceipt: Bool = false
        ) {
            var draft = ItemDraft(images: withReceipt ? SampleReceipt.pages() : [])
            draft.details.name = name
            draft.details.category = category
            draft.details.store = store
            draft.details.purchaseDay = today.adding(-boughtDaysAgo, .day)
            draft.details.term = term
            draft.details.price = price
            draft.details.currency = AppSettings.currency
            draft.details.serialNumber = serial
            insertSample(draft)
        }
    }
#endif
