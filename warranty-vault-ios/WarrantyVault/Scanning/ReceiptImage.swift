import ImageIO
import PDFKit
import UIKit

/// Turns scans, photos and PDFs into upright JPEG pages that are small enough to
/// keep and sharp enough to read.
enum ReceiptImage {
    static func jpeg(from image: UIImage) -> Data? {
        let pixels = CGSize(width: image.size.width * image.scale, height: image.size.height * image.scale)
        let scale = shrinkFactor(for: pixels)
        let size = CGSize(width: pixels.width * scale, height: pixels.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        // Drawing also bakes in the orientation, so the stored page is always upright.
        return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.7) { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }

    /// Reads an image file, or every page of a PDF.
    static func pages(from file: Data) -> [Data] {
        if let pdf = PDFDocument(data: file) {
            return (0..<min(pdf.pageCount, maxPages)).compactMap { index in
                guard let page = pdf.page(at: index) else { return nil }
                let bounds = page.bounds(for: .cropBox)
                // PDF sizes are in points. Three pixels per point keeps small print readable.
                return jpeg(from: page.thumbnail(
                    of: CGSize(width: bounds.width * 3, height: bounds.height * 3), for: .cropBox))
            }
        }
        guard let size = pixelSize(of: file),
            let image = downsampled(file, longestSide: max(size.width, size.height) * shrinkFactor(for: size)),
            let page = jpeg(from: image)
        else { return [] }
        return [page]
    }

    static func thumbnail(of page: Data) -> UIImage? {
        downsampled(page, longestSide: 480)
    }

    static let maxPages = 10

    /// Limits each side separately, so a long, narrow receipt keeps enough width to be read.
    private static func shrinkFactor(for size: CGSize) -> CGFloat {
        min(1, 1600 / min(size.width, size.height), 6000 / max(size.width, size.height))
    }

    private static func pixelSize(of data: Data) -> CGSize? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
            let height = properties[kCGImagePropertyPixelHeight] as? CGFloat, width > 0, height > 0
        else { return nil }
        return CGSize(width: width, height: height)
    }

    /// Decodes at the size needed instead of loading the full photo into memory first.
    private static func downsampled(_ data: Data, longestSide: CGFloat) -> UIImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: longestSide,
        ]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { return nil }
        return UIImage(cgImage: image)
    }
}
