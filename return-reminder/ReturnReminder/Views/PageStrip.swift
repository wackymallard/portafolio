import QuickLook
import SwiftUI

/// Thumbnails of the scanned pages. Tapping one opens it full screen, with zoom and sharing.
struct PageStrip: View {
    let pages: [Data]
    @State private var preview: URL?

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 12) {
                ForEach(Array(pages.enumerated()), id: \.offset) { index, data in
                    if let image = UIImage(data: data) {
                        Button { open(data, index: index) } label: {
                            Image(uiImage: image)
                                .resizable()
                                .scaledToFit()
                                .frame(height: 180)
                                .clipShape(.rect(cornerRadius: 8))
                                .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(.separator) }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Receipt page \(index + 1)")
                    }
                }
            }
            .padding(.vertical, 4)
        }
        .scrollIndicators(.hidden)
        .quickLookPreview($preview)
    }

    private func open(_ data: Data, index: Int) {
        let url = FileManager.default.temporaryDirectory.appending(path: "Receipt page \(index + 1).jpg")
        if (try? data.write(to: url, options: .atomic)) != nil { preview = url }
    }
}
