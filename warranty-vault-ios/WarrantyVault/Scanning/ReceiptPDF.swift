import CoreTransferable
import UIKit
import UniformTypeIdentifiers

/// A receipt as one PDF, for viewing full screen or sending with a claim.
struct ReceiptPDF: Transferable {
    let itemName: String
    let pages: [Data]

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(exportedContentType: .pdf) { SentTransferredFile(try $0.write()) }
    }

    /// Writes the PDF to a temporary file named after the item.
    func write() throws -> URL {
        let safeName = itemName.components(separatedBy: CharacterSet(charactersIn: "/\\:?%*|\"<>\n")).joined(separator: "-")
        let folder = FileManager.default.temporaryDirectory.appending(path: "Receipts", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appending(path: "\(safeName.prefix(80)) receipt.pdf")
        try data().write(to: url, options: .atomic)
        return url
    }

    private func data() -> Data {
        UIGraphicsPDFRenderer(bounds: .zero).pdfData { context in
            for image in pages.compactMap(UIImage.init(data:)) {
                let width = 612.0
                let page = CGRect(x: 0, y: 0, width: width, height: width * image.size.height / image.size.width)
                context.beginPage(withBounds: page, pageInfo: [:])
                image.draw(in: page)
            }
        }
    }
}
