import SwiftUI
import VaultKit

extension CalendarDay {
    /// "Mar 3, 2027"
    var shortFormat: String { date().formatted(.dateTime.month(.abbreviated).day().year()) }
    /// "March 3, 2027"
    var longFormat: String { date().formatted(.dateTime.month(.wide).day().year()) }
}

extension CoverageStatus {
    var title: String {
        switch self {
        case .endingSoon: "Ending soon"
        case .covered: "Covered"
        case .ended: "Ended"
        }
    }

    var color: Color {
        switch self {
        case .endingSoon: .endingSoon
        case .covered: .accentColor
        case .ended: .secondary
        }
    }
}

extension ItemCategory {
    var symbol: String {
        switch self {
        case .electronics: "tv"
        case .appliances: "washer"
        case .tools: "wrench.and.screwdriver"
        case .furniture: "chair.lounge"
        case .vehicle: "car"
        case .other: "shippingbox"
        }
    }
}

extension Decimal {
    func price(in currency: String?) -> String {
        formatted(.currency(code: currency ?? AppSettings.currency))
    }

    /// Without a symbol or thousands separators, for editing.
    var editable: String {
        formatted(.number.grouping(.never).precision(.fractionLength(2)))
    }
}

/// Drains from full on the day of purchase to empty when the warranty ends.
struct CoverageBar: View {
    let fractionLeft: Double
    let color: Color

    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                Capsule().fill(.quaternary)
                if fractionLeft > 0 {
                    Capsule().fill(color)
                        .frame(width: max(geometry.size.width * fractionLeft, geometry.size.height))
                }
            }
        }
        .accessibilityHidden(true)
    }
}

/// A receipt page at a small size, loaded off the main thread.
struct PageThumbnail: View {
    let page: Data
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            Color(.secondarySystemFill)
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            }
        }
        .frame(width: 84, height: 112)
        .clipShape(.rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(.separator) }
        .task(id: page) {
            let page = page
            image = await Task.detached { ReceiptImage.thumbnail(of: page) }.value
        }
    }
}
