import AVFoundation
import Observation
import Photos
import PhotoCleanupCore
import UIKit

/// Everything the app does with the user's photo library: permission,
/// reading metadata, loading images and videos, and deleting.
@MainActor
@Observable
final class PhotoLibraryService {
    private(set) var authorizationStatus: PHAuthorizationStatus

    private let imageManager = PHCachingImageManager()

    init() {
        authorizationStatus = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    }

    var isLimited: Bool { authorizationStatus == .limited }

    // MARK: Permission

    func requestAccess() async {
        authorizationStatus = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
    }

    func refreshAuthorizationStatus() {
        authorizationStatus = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    }

    // MARK: Reading the library

    /// Lightweight info about every photo and video in the library.
    /// Runs off the main thread; large libraries take a moment.
    func loadPhotoItems() async -> [PhotoItem] {
        await Task.detached(priority: .userInitiated) {
            let options = PHFetchOptions()
            options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: true)]
            let assets = PHAsset.fetchAssets(with: options)

            var items: [PhotoItem] = []
            items.reserveCapacity(assets.count)
            assets.enumerateObjects { asset, _, _ in
                let kind: MediaKind
                switch asset.mediaType {
                case .image: kind = .photo
                case .video: kind = .video
                default: return // audio and unknown types
                }
                items.append(PhotoItem(
                    id: asset.localIdentifier,
                    creationDate: asset.creationDate,
                    isScreenshot: asset.mediaSubtypes.contains(.photoScreenshot),
                    kind: kind,
                    duration: asset.duration
                ))
            }
            return items
        }.value
    }

    // MARK: Images

    /// Streams an image for a photo, or a still frame for a video: a quick
    /// low-quality version first if one is ready, then the full-quality one.
    /// Downloads from iCloud if needed.
    func images(for photoID: String, targetSize: CGSize, fill: Bool = false) -> AsyncStream<UIImage> {
        let manager = imageManager
        return AsyncStream { continuation in
            guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [photoID], options: nil).firstObject else {
                continuation.finish()
                return
            }
            let requestID = manager.requestImage(
                for: asset,
                targetSize: targetSize,
                contentMode: fill ? .aspectFill : .aspectFit,
                options: Self.imageRequestOptions()
            ) { image, info in
                if let image {
                    continuation.yield(image)
                }
                let isDegraded = (info?[PHImageResultIsDegradedKey] as? Bool) ?? false
                let isCancelled = (info?[PHImageCancelledKey] as? Bool) ?? false
                let failed = info?[PHImageErrorKey] != nil
                if !isDegraded || isCancelled || failed {
                    continuation.finish()
                }
            }
            continuation.onTermination = { _ in
                manager.cancelImageRequest(requestID)
            }
        }
    }

    /// Loads a video for playback, downloading it from iCloud if needed.
    /// Yields one player item, or none if the video can't be loaded.
    /// Stopping the iteration cancels the download.
    func playerItems(for videoID: String) -> AsyncStream<AVPlayerItem> {
        let manager = imageManager
        return AsyncStream { continuation in
            guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [videoID], options: nil).firstObject,
                  asset.mediaType == .video
            else {
                continuation.finish()
                return
            }
            let options = PHVideoRequestOptions()
            options.isNetworkAccessAllowed = true
            options.deliveryMode = .mediumQualityFormat
            let requestID = manager.requestPlayerItem(forVideo: asset, options: options) { item, _ in
                if let item {
                    continuation.yield(item)
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in
                manager.cancelImageRequest(requestID)
            }
        }
    }

    /// Starts loading the next few photos so swiping feels instant.
    func preheat(photoIDs: [String], targetSize: CGSize) {
        guard !photoIDs.isEmpty else { return }
        let result = PHAsset.fetchAssets(withLocalIdentifiers: photoIDs, options: nil)
        let assets = result.objects(at: IndexSet(integersIn: 0..<result.count))
        imageManager.startCachingImages(
            for: assets,
            targetSize: targetSize,
            contentMode: .aspectFit,
            options: Self.imageRequestOptions()
        )
    }

    func stopPreheating() {
        imageManager.stopCachingImagesForAllAssets()
    }

    private nonisolated static func imageRequestOptions() -> PHImageRequestOptions {
        let options = PHImageRequestOptions()
        options.deliveryMode = .opportunistic
        options.resizeMode = .fast
        options.isNetworkAccessAllowed = true
        return options
    }

    // MARK: Deleting

    /// Moves photos and videos to Recently Deleted. iOS asks the user to
    /// confirm first, and throws if they decline.
    func deletePhotos(withIDs ids: [String]) async throws {
        guard !ids.isEmpty else { return }
        let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
        guard assets.count > 0 else { return }
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetChangeRequest.deleteAssets(assets)
        }
    }

    /// Roughly how much storage the items use, including Live Photo videos
    /// and edited versions. Returns 0 if iOS doesn't report sizes.
    func estimatedFileSize(ofPhotoIDs ids: [String]) async -> Int64 {
        guard !ids.isEmpty else { return 0 }
        return await Task.detached(priority: .utility) {
            let assets = PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil)
            let fileSizeKey = "fileSize"
            var total: Int64 = 0
            assets.enumerateObjects { asset, _, _ in
                for resource in PHAssetResource.assetResources(for: asset) {
                    // PHAssetResource has no public size property. Its `fileSize`
                    // value is the common workaround; check it exists so a future
                    // iOS change can't crash the app.
                    guard resource.responds(to: NSSelectorFromString(fileSizeKey)),
                          let size = resource.value(forKey: fileSizeKey) as? NSNumber
                    else { continue }
                    total += size.int64Value
                }
            }
            return total
        }.value
    }
}
