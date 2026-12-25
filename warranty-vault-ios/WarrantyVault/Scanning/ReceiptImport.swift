import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import VisionKit

enum ReceiptSource {
    case camera, photos, files
}

/// A receipt on its way in. Loading can take a moment, such as when a photo is still
/// in iCloud, so the form opens first and shows progress while this runs.
struct ReceiptImport: Identifiable {
    let id = UUID()
    let loadPages: @Sendable () async -> [Data]
}

extension View {
    /// Shows the scanner, photo picker or file picker for `source`, then hands over what was chosen.
    /// Nothing is handed over if the owner cancels.
    func importsReceipt(from source: Binding<ReceiptSource?>, onImport: @escaping (ReceiptImport) -> Void) -> some View {
        modifier(ReceiptImporter(source: source, onImport: onImport))
    }
}

private struct ReceiptImporter: ViewModifier {
    @Binding var source: ReceiptSource?
    let onImport: (ReceiptImport) -> Void

    private enum Problem { case cameraOff, noScanner, failed }

    @Environment(\.openURL) private var openURL
    @State private var isScanning = false
    @State private var isPickingPhotos = false
    @State private var isPickingFiles = false
    @State private var scan: ReceiptImport?
    @State private var photos: [PhotosPickerItem] = []
    @State private var problem: Problem?

    func body(content: Content) -> some View {
        content
            .onChange(of: source) { start() }
            // Delivered after the scanner has closed, because the form can't open on top of it.
            .fullScreenCover(isPresented: $isScanning, onDismiss: deliverScan) {
                DocumentScanner(onScan: finishScan, onFailure: failScan) { isScanning = false }
                    .ignoresSafeArea()
            }
            .photosPicker(
                isPresented: $isPickingPhotos, selection: $photos, maxSelectionCount: ReceiptImage.maxPages,
                matching: .images)
            .onChange(of: photos) { deliverPhotos() }
            .fileImporter(
                isPresented: $isPickingFiles, allowedContentTypes: [.pdf, .image], allowsMultipleSelection: true,
                onCompletion: deliverFiles)
            .alert(
                problem == .cameraOff ? "Camera access is off" : "This receipt couldn't be scanned",
                isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } }),
                presenting: problem
            ) { problem in
                if problem == .cameraOff {
                    Button("Open Settings") { openURL(URL(string: UIApplication.openSettingsURLString)!) }
                    Button("Cancel", role: .cancel) {}
                } else {
                    Button("OK") {}
                }
            } message: { problem in
                switch problem {
                case .cameraOff: Text("Allow the camera in Settings to scan receipts.")
                case .noScanner: Text("This device has no camera for scanning. Choose a photo or a file instead.")
                case .failed: Text("Something went wrong with the camera. Try again, or choose a photo instead.")
                }
            }
    }

    private func start() {
        guard let requested = source else { return }
        source = nil
        switch requested {
        case .photos: isPickingPhotos = true
        case .files: isPickingFiles = true
        case .camera: startScanning()
        }
    }

    // MARK: Camera

    private func startScanning() {
        guard VNDocumentCameraViewController.isSupported else {
            #if DEBUG && targetEnvironment(simulator)
                // The simulator has no camera, so it "scans" a made-up receipt.
                onImport(ReceiptImport {
                    if LaunchOptions.scanNeverLoads { try? await Task.sleep(for: .seconds(3600)) }
                    return SampleReceipt.pages(asPDF: LaunchOptions.scansPDF)
                })
            #else
                problem = .noScanner
            #endif
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .denied, .restricted: problem = .cameraOff
        default: isScanning = true
        }
    }

    private func finishScan(_ images: [UIImage]) {
        scan = ReceiptImport { images.prefix(ReceiptImage.maxPages).compactMap(ReceiptImage.jpeg(from:)) }
        isScanning = false
    }

    private func failScan() {
        isScanning = false
        // The owner may have just said no to the camera.
        problem = AVCaptureDevice.authorizationStatus(for: .video) == .denied ? .cameraOff : .failed
    }

    private func deliverScan() {
        guard let finished = scan else { return }
        scan = nil
        onImport(finished)
    }

    // MARK: Photos and files

    private func deliverPhotos() {
        guard !photos.isEmpty else { return }
        let chosen = photos
        photos = []
        onImport(ReceiptImport {
            var pages: [Data] = []
            for photo in chosen {
                if let data = try? await photo.loadTransferable(type: Data.self) {
                    pages += ReceiptImage.pages(from: data)
                }
            }
            return pages
        })
    }

    private func deliverFiles(_ result: Result<[URL], Error>) {
        guard let urls = try? result.get(), !urls.isEmpty else { return }
        onImport(ReceiptImport {
            let pages = urls.flatMap { url -> [Data] in
                // Files outside the app can only be read between these two calls.
                let isScoped = url.startAccessingSecurityScopedResource()
                defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
                return (try? Data(contentsOf: url)).map(ReceiptImage.pages(from:)) ?? []
            }
            return Array(pages.prefix(ReceiptImage.maxPages))
        })
    }
}

/// Apple's document camera, which finds the edges of the receipt and straightens it.
private struct DocumentScanner: UIViewControllerRepresentable {
    let onScan: ([UIImage]) -> Void
    let onFailure: () -> Void
    let onCancel: () -> Void

    func makeUIViewController(context: Context) -> VNDocumentCameraViewController {
        let controller = VNDocumentCameraViewController()
        controller.delegate = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: VNDocumentCameraViewController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, VNDocumentCameraViewControllerDelegate {
        private let scanner: DocumentScanner

        init(_ scanner: DocumentScanner) { self.scanner = scanner }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan
        ) {
            scanner.onScan((0..<scan.pageCount).map(scan.imageOfPage(at:)))
        }

        func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
            scanner.onCancel()
        }

        func documentCameraViewController(
            _ controller: VNDocumentCameraViewController, didFailWithError error: Error
        ) {
            scanner.onFailure()
        }
    }
}
