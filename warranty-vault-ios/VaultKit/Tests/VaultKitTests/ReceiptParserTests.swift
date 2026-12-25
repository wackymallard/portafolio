import Foundation
import Testing

@testable import VaultKit

/// Shorthand for a day: `d(20260415)`.
func d(_ key: Int) -> CalendarDay { CalendarDay(key: key)! }

func money(_ text: String) -> Decimal { Decimal(string: text, locale: Locale(identifier: "en_US_POSIX"))! }

private func read(_ text: String, today: Int = 20261225, dayFirst: Bool = false) -> ReceiptReading {
    ReceiptParser(today: d(today), dayFirst: dayFirst).read(text: text)
}

@Suite struct WholeReceiptTests {
    @Test func electronicsStore() {
        let reading = read(
            """
            BEST BUY
            BEST BUY #1402
            555 9th St, San Francisco, CA 94103
            (415) 626-9682
            Keep your receipt!
            Val #: 0113-4421-8890-1276
            1402 003 2210 11/28/2026 14:32
            6505727 SONY WH1000XM5 BLK 348.00
            S/N: 5021873DE
            6418599 HDMI CABLE 6FT 19.99
            SUBTOTAL 367.99
            SALES TAX 8.625% 31.74
            TOTAL 399.73
            ************1234 VISA 399.73
            RETURN BY 01/15/2027
            """)
        #expect(reading.store == "Best Buy")
        #expect(reading.purchaseDay == d(20261128))
        #expect(reading.items == [
            .init(name: "Sony WH1000XM5 BLK", price: money("348.00")),
            .init(name: "HDMI Cable 6FT", price: money("19.99")),
        ])
        #expect(reading.total == money("399.73"))
        #expect(reading.serialNumber == "5021873DE")
        #expect(reading.term == nil)
    }

    @Test func hardwareStoreWithNamesAboveTheirPrices() {
        let reading = read(
            """
            THE HOME DEPOT
            More saving. More doing.
            4511 STORE MGR JANE 323-555-0100
            0601 00054 71235 03/04/26 09:12 AM
            SALE CASHIER ANA
            885911478717 DCD771C2 <A>
            DEWALT 20V MAX DRILL KIT
            2@99.00 198.00
            MAX REFUND VALUE $198.00/2
            SUBTOTAL 198.00
            SALES TAX 18.81
            TOTAL $216.81
            RETURN POLICY DEFINITIONS
            POLICY ID DAYS POLICY EXPIRES ON
            A 1 90 06/02/2026
            """)
        #expect(reading.store == "The Home Depot")
        #expect(reading.purchaseDay == d(20260304))
        #expect(reading.items.first == .init(name: "Dewalt 20V MAX Drill KIT", price: money("99.00")))
        #expect(reading.total == money("216.81"))
    }

    @Test func emailedInvoiceWithTheTotalFirst() {
        let reading = read(
            """
            amazon.com
            Final Details for Order #112-4458812-9921034
            Order Placed: November 2, 2026
            Order Total: $1,429.31
            Items Ordered Price
            1 of: LG C4 65-Inch OLED evo TV $1,296.99
            Sold by: Amazon.com Services LLC
            Condition: New
            Item(s) Subtotal: $1,296.99
            Shipping & Handling: $0.00
            Total before tax: $1,296.99
            Estimated Tax: $132.32
            Grand Total: $1,429.31
            """)
        #expect(reading.store == "Amazon")
        #expect(reading.purchaseDay == d(20261102))
        #expect(reading.items.count == 1)
        #expect(reading.items.first?.name.contains("LG C4 65-Inch OLED evo TV") == true)
        #expect(reading.items.first?.price == money("1296.99"))
        #expect(reading.total == money("1429.31"))
    }

    @Test func mexicanDepartmentStore() {
        let reading = read(
            """
            LIVERPOOL
            DISTRIBUIDORA LIVERPOOL SA DE CV
            RFC DLI931201MI9
            SUCURSAL INSURGENTES
            FECHA: 05/04/2026 18:47
            1 LAVADORA SAMSUNG 20KG 12,499.00
            GARANTÍA: 2 AÑOS
            NO. DE SERIE: 0AHK5BNR700412
            SUBTOTAL 10,775.00
            IVA 16% 1,724.00
            TOTAL MXN 12,499.00
            CAMBIOS Y DEVOLUCIONES HASTA 05/05/2026
            """)
        #expect(reading.store == "Liverpool")
        // "FECHA" means day first, even on a phone set to US dates.
        #expect(reading.purchaseDay == d(20260405))
        #expect(reading.items == [.init(name: "Lavadora Samsung 20KG", price: money("12499.00"))])
        #expect(reading.total == money("12499.00"))
        #expect(reading.currency == "MXN")
        #expect(reading.term == .length(2, .year))
        #expect(reading.serialNumber == "0AHK5BNR700412")
    }

    @Test func spanishElectronicsStoreInEuros() {
        let reading = read(
            """
            MediaMarkt
            C/ Alcalá 45, 28014 Madrid
            CIF A-82037292
            FACTURA SIMPLIFICADA
            Fecha: 7 de enero de 2026  Hora: 11:20
            Portátil Lenovo IdeaPad 5  1.099,00 €
            Ratón inalámbrico  24,99 €
            Total EUR 1.123,99
            Tarjeta 1.123,99
            Garantía legal de 3 años
            """, dayFirst: true)
        #expect(reading.store == "MediaMarkt")
        #expect(reading.purchaseDay == d(20260107))
        #expect(reading.items.map(\.name) == ["Portátil Lenovo IdeaPad", "Ratón inalámbrico"])
        #expect(reading.items.first?.price == money("1099.00"))
        #expect(reading.total == money("1123.99"))
        #expect(reading.currency == "EUR")
        #expect(reading.term == .length(3, .year))
    }

    @Test func warehouseStoreWithTaxLettersAndASeparateProtectionPlan() {
        let reading = read(
            """
            COSTCO
            WHOLESALE
            Lakewood #1012
            Member 111824455512
            E 1475822 SAMSUNG 55Q70 697.99 A
            E 1475822 /1475822 100.00-A
            9988 2YR SQTRADE 49.99 A
            SUBTOTAL 647.98
            TAX 45.36
            **** TOTAL 693.34
            AMOUNT: $693.34
            12/02/2026 17:40 1012 14 188 72
            """)
        #expect(reading.store == "Costco")
        #expect(reading.purchaseDay == d(20261202))
        #expect(reading.items == [.init(name: "Samsung 55Q70", price: money("697.99"))])
        #expect(reading.total == money("693.34"))
        #expect(reading.term == .length(2, .year))
    }

    @Test func britishStoreWithThePriceUnderTheName() {
        let reading = read(
            """
            Currys
            Unit 4, Retail Park, Leeds LS1 4AP
            VAT No: 226 6599 33
            Date: 03/12/2026 Time: 13:05
            NINJA AF300UK AIR FRYER
            649213 £179.99
            Total £179.99
            Guarantee: 2 years manufacturer
            Items may be returned within 21 days
            """, dayFirst: true)
        #expect(reading.purchaseDay == d(20261203))
        #expect(reading.items == [.init(name: "Ninja AF300UK AIR Fryer", price: money("179.99"))])
        #expect(reading.currency == "GBP")
        #expect(reading.term == .length(2, .year))
    }

    @Test func misreadCharacters() {
        let reading = read(
            """
            Best Buy #0482
            0482 011 3321 12/19/2026 11 :04
            6525421 LG 27 M0NITOR 249. 99 N
            T0TAL 270 .61
            """)
        #expect(reading.items == [.init(name: "LG 27 Monitor", price: money("249.99"))])
        #expect(reading.total == money("270.61"))
    }

    @Test func unknownStoreUsesTheLargestTextNearTheTop() {
        let rows = [
            ReceiptRow("Welcome to", height: 0.012), ReceiptRow("NORTHGATE ELECTRONICS", height: 0.03),
            ReceiptRow("12 Market Street", height: 0.012), ReceiptRow("Date 2026-02-10", height: 0.012),
            ReceiptRow("ESPRESSO MACHINE 249.00", height: 0.012), ReceiptRow("TOTAL 249.00", height: 0.014),
        ]
        let reading = ReceiptParser(today: d(20261225), dayFirst: false).read(rows)
        #expect(reading.store == "Northgate Electronics")
        #expect(reading.purchaseDay == d(20260210))
    }

    @Test func nothingUsefulGivesAnEmptyReading() {
        #expect(read("") == ReceiptReading())
        #expect(read("~~~\n....\n12345") == ReceiptReading())
    }
}

@Suite struct PurchaseDateTests {
    @Test(arguments: [
        ("Date: 2026-01-15", 20260115), ("01/15/2026", 20260115), ("15/01/2026", 20260115), ("01-15-26 14:20", 20260115),
        ("15.01.2026", 20260115), ("Jan 15, 2026", 20260115), ("January 15th, 2026", 20260115),
        ("15 January 2026", 20260115), ("15-JAN-26", 20260115), ("Sept. 3, 2026", 20260903),
        ("15 de enero de 2026", 20260115), ("15/ENE/2026", 20260115), ("3 de septiembre del 2026", 20260903),
    ])
    func formats(text: String, expected: Int) {
        #expect(read(text).purchaseDay == d(expected))
    }

    @Test func ambiguousDatesFollowTheRegion() {
        #expect(read("03/04/2026").purchaseDay == d(20260304))
        #expect(read("03/04/2026", dayFirst: true).purchaseDay == d(20260403))
    }

    @Test func ambiguousDatesAreNeverInTheFuture() {
        // Read as 10 March, because 3 October hasn't happened yet.
        #expect(read("10/03/2026", today: 20260320).purchaseDay == d(20260310))
        #expect(read("12/31/2027").purchaseDay == nil)
    }

    @Test func otherDatesAreIgnored() {
        #expect(read("Return by 02/01/2026").purchaseDay == nil)
        #expect(read("Offer valid 01/01/2026 to 01/31/2026").purchaseDay == nil)
        #expect(read("Return by:\n02/01/2026\n01/02/2026").purchaseDay == d(20260102))
    }

    @Test func aLabelledDateBeatsAnEarlierOne() {
        #expect(read("Printed 05/01/2026\nPurchase date 04/20/2026").purchaseDay == d(20260420))
        #expect(read("05/01/2026\nOrder date\n04/20/2026").purchaseDay == d(20260420))
    }

    @Test func impossibleDatesAndPhoneNumbersAreIgnored() {
        #expect(read("31/02/2026").purchaseDay == nil)
        #expect(read("Tel 555-01-2026-99").purchaseDay == nil)
        #expect(read("99/99/9999").purchaseDay == nil)
    }
}

@Suite struct MoneyTests {
    @Test(arguments: [
        ("TOTAL 129.99", "129.99"), ("TOTAL $1,299.00", "1299.00"), ("TOTAL 1.299,00 €", "1299.00"),
        ("TOTAL USD 45.10", "45.10"), ("T0TAL $ 45 .10", "45.10"), ("Total: £89.50", "89.50"), ("TOTAL $1,299", "1299"),
        ("TOTAL\n129.99", "129.99"), ("BALANCE DUE 12.00", "12.00"), ("TOTAL 3 129.99", "129.99"),
    ])
    func totals(text: String, expected: String) {
        #expect(read(text).total == money(expected))
    }

    @Test func subtotalsSavingsAndTaxAreNotTheTotal() {
        #expect(read("SUBTOTAL 10.00\nTOTAL TAX 1.00\nTOTAL SAVINGS 99.00\nTOTAL 11.00").total == money("11.00"))
        #expect(read("SUB-TOTAL 10.00").total == nil)
        #expect(read("TOTAL ITEMS SOLD 4").total == nil)
    }

    @Test(arguments: [("$5.00", nil), ("5,00 €", "EUR"), ("EUR 5.00", "EUR"), ("£5.00", "GBP"), ("MX$5.00", "MXN")])
    func currencies(price: String, expected: String?) {
        #expect(read("TOTAL \(price)").currency == expected)
    }

    @Test func discountsPaymentsAndPercentagesAreNotItems() {
        let reading = read(
            """
            BLENDER PRO 750 199.99 T
            MEMBER DISCOUNT 20.00-
            STORE COUPON -5.00
            2 YR PROTECTION PLAN 29.99
            TAX 8.25% 14.44
            CASH 220.00
            CHANGE 0.57
            """)
        #expect(reading.items == [.init(name: "Blender PRO 750", price: money("199.99"))])
        #expect(reading.term == .length(2, .year))
    }

    @Test(arguments: [
        ("1299", "1299"), ("1299.5", "1299.5"), ("1,299.00", "1299.00"), ("1.299,00", "1299.00"), ("1,299", "1299"),
        ("49,9", "49.9"), ("$ 12.34", "12.34"), (".99", "0.99"),
    ])
    func typedPrices(text: String, expected: String) {
        #expect(Price.parse(text) == money(expected))
    }

    @Test func typedNonsenseIsNotAPrice() {
        #expect(Price.parse("") == nil)
        #expect(Price.parse("free") == nil)
        #expect(Price.parse(".") == nil)
    }
}

@Suite struct WarrantyWordingTests {
    @Test(arguments: [
        ("2 YEAR LIMITED WARRANTY", WarrantyTerm.length(2, .year)), ("Warranty: 90 days", .length(90, .day)),
        ("1-yr manufacturer's warranty", .length(1, .year)), ("Warranty 24 months", .length(2, .year)),
        ("18 month warranty", .length(18, .month)), ("2YR PROTECTION PLAN", .length(2, .year)),
        ("ONE YEAR GUARANTEE", .length(1, .year)), ("two (2) year warranty", .length(2, .year)),
        ("Limited lifetime warranty", .lifetime), ("WARRANTY\n3 YEARS", .length(3, .year)),
        ("Garantía de 12 meses", .length(1, .year)), ("GARANTIA 1 AÑO CON EL FABRICANTE", .length(1, .year)),
        ("Garantía de por vida", .lifetime),
    ])
    func terms(text: String, expected: WarrantyTerm) {
        #expect(read(text).term == expected)
    }

    @Test(arguments: [
        "30 day return policy", "No warranty", "Ask about our extended warranty", "Sin garantía 30 días",
        "Warranty void if seal is broken",
    ])
    func notTerms(text: String) {
        #expect(read(text).term == nil)
    }

    @Test(arguments: [
        ("SN: C02XK1ABJG5H", "C02XK1ABJG5H"), ("Serial No. 88-1234-AB", "88-1234-AB"), ("IMEI 356938035643809", "356938035643809"),
        ("Serial number: abc12345", "ABC12345"),
    ])
    func serialNumbers(text: String, expected: String) {
        #expect(read(text).serialNumber == expected)
    }

    @Test func wordsAreNotSerialNumbers() {
        #expect(read("SNACK12345 BOX 3.99").serialNumber == nil)
        #expect(read("Serial number required for returns").serialNumber == nil)
    }
}
