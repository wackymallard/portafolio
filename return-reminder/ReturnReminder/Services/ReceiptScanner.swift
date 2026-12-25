import ReturnReminderCore
import UIKit
import Vision

/// Pages that have been read and are ready for the person to check.
struct ScannedReceipt {
    var parsed: ParsedReceipt
    var pages: [Data]
}

/// Turns photos of a receipt into its details. Everything happens on the device.
enum ReceiptScanner {
    static func read(_ images: [UIImage], today: CalendarDay = CalendarDay(.now)) async throws -> ScannedReceipt {
        try await Task.detached(priority: .userInitiated) {
            var rows: [String] = []
            var pages: [Data] = []
            for image in images {
                rows += try recognizeRows(in: image)
                if let data = image.scaled(toFit: 2200).jpegData(compressionQuality: 0.7) { pages.append(data) }
            }
            let parser = ReceiptParser(today: today, dayFirst: Locale.current.writesDayFirst)
            return ScannedReceipt(parsed: parser.parse(rows), pages: pages)
        }.value
    }

    static func recognizeRows(in image: UIImage) throws -> [String] {
        guard let cgImage = image.cgImage else { return [] }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["en-US", "es-ES"]
        request.usesLanguageCorrection = true
        try VNImageRequestHandler(cgImage: cgImage, orientation: image.cgOrientation).perform([request])

        let fragments = (request.results ?? []).compactMap { result -> TextFragment? in
            guard let text = result.topCandidates(1).first?.string else { return nil }
            // Vision measures from the bottom left; the core package measures from the top left.
            return TextFragment(text: text, minX: result.boundingBox.minX,
                                midY: 1 - result.boundingBox.midY, height: result.boundingBox.height)
        }
        return TextRows.build(from: fragments)
    }
}

private extension Locale {
    var writesDayFirst: Bool {
        let format = DateFormatter.dateFormat(fromTemplate: "dMy", options: 0, locale: self) ?? "M/d/y"
        guard let day = format.firstIndex(of: "d"), let month = format.firstIndex(of: "M") else { return false }
        return day < month
    }
}

private extension UIImage {
    var cgOrientation: CGImagePropertyOrientation {
        switch imageOrientation {
        case .up: .up
        case .down: .down
        case .left: .left
        case .right: .right
        case .upMirrored: .upMirrored
        case .downMirrored: .downMirrored
        case .leftMirrored: .leftMirrored
        case .rightMirrored: .rightMirrored
        @unknown default: .up
        }
    }

    /// Shrinks the image so its longest side is at most `limit` pixels.
    func scaled(toFit limit: CGFloat) -> UIImage {
        let pixels = CGSize(width: size.width * scale, height: size.height * scale)
        let ratio = min(1, limit / max(pixels.width, pixels.height, 1))
        let target = CGSize(width: pixels.width * ratio, height: pixels.height * ratio)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: target))
        }
    }
}
