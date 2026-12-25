import Foundation
import VaultKit
import Vision

/// Reads receipts with Apple's on-device text recognition. Nothing leaves the phone.
enum ReceiptReader {
    /// The receipt's text, one printed line per line.
    static func rows(in pages: [Data]) async -> [ReceiptRow] {
        await Task.detached(priority: .userInitiated) {
            pages.flatMap { ReceiptLayout.rows(from: fragments(in: $0)) }
        }.value
    }

    private static func fragments(in page: Data) -> [TextFragment] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["en-US", "es-ES"]
        // Correction "fixes" model numbers and abbreviations into dictionary words.
        request.usesLanguageCorrection = false
        do {
            try VNImageRequestHandler(data: page).perform([request])
        } catch {
            return []
        }
        return (request.results ?? []).compactMap { found in
            guard let text = found.topCandidates(1).first?.string else { return nil }
            // Vision measures from the bottom of the image. Receipts are read from the top.
            return TextFragment(
                text: text,
                start: (found.topLeft.x, 1 - (found.topLeft.y + found.bottomLeft.y) / 2),
                end: (found.topRight.x, 1 - (found.topRight.y + found.bottomRight.y) / 2),
                height: found.topLeft.y - found.bottomLeft.y)
        }
    }
}

extension ReceiptParser {
    static func current(today: CalendarDay) -> ReceiptParser {
        ReceiptParser(today: today, dayFirst: AppSettings.dayComesFirst)
    }
}
