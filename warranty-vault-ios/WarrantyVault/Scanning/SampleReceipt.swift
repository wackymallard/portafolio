#if DEBUG
    import UIKit
    import VaultKit

    /// Draws a receipt from a made-up store, for the simulator, which has no camera.
    enum SampleReceipt {
        /// The date is recent, so the warranty is still running whenever this is used.
        private static var purchaseDay: CalendarDay { CalendarDay(Date()).adding(-12, .day) }

        /// - Parameter asPDF: Sends the receipt through the same steps as an imported PDF.
        static func pages(asPDF: Bool = false) -> [Data] {
            guard let page = ReceiptImage.jpeg(from: image()) else { return [] }
            guard asPDF else { return [page] }
            let pdf = try? Data(contentsOf: ReceiptPDF(itemName: "Sample", pages: [page]).write())
            return pdf.map(ReceiptImage.pages(from:)) ?? []
        }

        private static func image() -> UIImage {
            let day = purchaseDay
            let numbers = AppSettings.dayComesFirst ? [day.day, day.month] : [day.month, day.day]
            let date = numbers.map { String(format: "%02d/", $0) }.joined() + String(day.year)
            let lines: [(left: String, right: String, size: CGFloat)] = [
                ("NORTHGATE ELECTRONICS", "", 52),
                ("214 Harbor Street", "", 28),
                ("(555) 010-0142", "", 28),
                ("", "", 28),
                (date, "14:32", 30),
                ("", "", 28),
                ("SONY WH1000XM5 BLK", "348.00", 32),
                ("  S/N: 5021873DE", "", 28),
                ("USB-C CABLE 2M", "14.99", 32),
                ("", "", 28),
                ("SUBTOTAL", "362.99", 32),
                ("SALES TAX", "31.31", 32),
                ("TOTAL", "394.30", 44),
                ("VISA **** 1234", "394.30", 30),
                ("", "", 28),
                ("2 YEAR LIMITED WARRANTY", "", 30),
                ("Return within 30 days", "", 28),
            ]
            let size = CGSize(width: 900, height: 1240)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            return UIGraphicsImageRenderer(size: size, format: format).image { context in
                UIColor(white: 0.32, alpha: 1).setFill()
                context.fill(CGRect(origin: .zero, size: size))
                // Slightly crooked, like a real photo.
                context.cgContext.translateBy(x: 30, y: 38)
                context.cgContext.rotate(by: -0.015)
                UIColor(white: 0.98, alpha: 1).setFill()
                context.fill(CGRect(x: 0, y: 0, width: 840, height: 1180))

                var y: CGFloat = 50
                for line in lines {
                    let attributes: [NSAttributedString.Key: Any] = [
                        .font: UIFont.monospacedSystemFont(ofSize: line.size, weight: line.size > 40 ? .bold : .medium),
                        .foregroundColor: UIColor(white: 0.12, alpha: 1),
                    ]
                    (line.left as NSString).draw(at: CGPoint(x: 60, y: y), withAttributes: attributes)
                    let right = line.right as NSString
                    let width = right.size(withAttributes: attributes).width
                    right.draw(at: CGPoint(x: 780 - width, y: y), withAttributes: attributes)
                    y += line.size * 1.9
                }
            }
        }
    }
#endif
