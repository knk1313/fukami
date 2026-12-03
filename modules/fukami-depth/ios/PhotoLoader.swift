import AVFoundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

/**
 写真のファイルを、アプリで扱いやすい形にする。
 - 写真：EXIFの向きを画素に反映したJPEG（向きの情報に頼らずに描けるように）
 - 深度：写真に埋め込まれた視差（なければ深度）を、写真と同じ向きの8ビットの灰色のPNGにする。白いほど近い
 */
enum PhotoLoader {
  static func load(url: URL, into directory: URL) throws -> [String: Any] {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
      throw PhotoLoadException(url.lastPathComponent)
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let orientationValue = (properties[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: orientationValue) ?? .up
    let pixelWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
    let pixelHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0

    // 元の大きさのまま、向きだけを画素に反映する
    var options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
    ]
    // 大きさの情報がない写真では、縮めないように元の画像から大きさを読む
    var longSide = max(pixelWidth, pixelHeight)
    if longSide == 0, let full = CGImageSourceCreateImageAtIndex(source, 0, nil) {
      longSide = max(full.width, full.height)
    }
    if longSide > 0 {
      options[kCGImageSourceThumbnailMaxPixelSize] = longSide
    }
    guard let upright = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw PhotoLoadException(url.lastPathComponent)
    }

    let id = UUID().uuidString
    let photoURL = directory.appendingPathComponent("\(id).jpg")
    try write(upright, to: photoURL, type: UTType.jpeg, quality: 0.95)

    var result: [String: Any] = [
      "uri": photoURL.absoluteString,
      "width": upright.width,
      "height": upright.height,
    ]
    // 深度が壊れていても、色の変換は当てられるように、写真だけを返す
    if let depth = try? extractDepth(
      source: source,
      orientation: orientation,
      to: directory.appendingPathComponent("\(id)-depth.png")
    ) {
      result["depth"] = depth
    }
    return result
  }

  /**
   RAWと、同時に撮った普通の写真から、アプリで扱う写真を作る。
   - 写真：RAWを現像したもの（RawDeveloper）
   - 深度：普通の写真に埋め込まれた深度を、load と同じ形にしたもの
   普通の写真は深度を取るためだけに使い、終わったらRAWと一緒に消す（写真の元はRAWだけにする）
   */
  static func loadRaw(rawURL: URL, processedURL: URL, into directory: URL) throws -> [String: Any] {
    // 現像に失敗しても、大きなRAWと普通の写真がキャッシュに残らないようにする
    defer {
      removeIfOwned(processedURL, directory: directory)
      removeIfOwned(rawURL, directory: directory)
    }
    let id = UUID().uuidString
    let photoURL = directory.appendingPathComponent("\(id).jpg")
    let developed: RawDeveloper.Developed
    do {
      developed = try RawDeveloper.develop(rawURL: rawURL, to: photoURL)
    } catch {
      try? FileManager.default.removeItem(at: photoURL)
      throw error
    }

    var result: [String: Any] = [
      "uri": photoURL.absoluteString,
      "width": developed.width,
      "height": developed.height,
      "fromRaw": true,
    ]
    // 深度は普通の写真から取る。普通の写真になければ、RAWに付いていないかも見る。
    // 深度が壊れていても、RAWの写真だけで仕上げられるようにする
    let depthURL = directory.appendingPathComponent("\(id)-depth.png")
    for url in [processedURL, rawURL] {
      if let depth = try? extractDepth(fileURL: url, to: depthURL) {
        result["depth"] = depth
        break
      }
    }

    return result
  }

  /** アプリのキャッシュ（directory）の中のファイルだけを消す。写真のライブラリなど、外のファイルには触らない */
  private static func removeIfOwned(_ url: URL, directory: URL) {
    let base = directory.standardizedFileURL.resolvingSymlinksInPath().path + "/"
    let target = url.standardizedFileURL.resolvingSymlinksInPath().path
    guard url.isFileURL, target.hasPrefix(base) else { return }
    try? FileManager.default.removeItem(at: url)
  }

  /** ファイルの向きを読んでから extractDepth を呼ぶ。深度がなければ nil */
  private static func extractDepth(fileURL: URL, to url: URL) throws -> [String: Any]? {
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil) else {
      return nil
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let orientationValue = (properties[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: orientationValue) ?? .up
    return try extractDepth(source: source, orientation: orientation, to: url)
  }

  private static func extractDepth(
    source: CGImageSource,
    orientation: CGImagePropertyOrientation,
    to url: URL
  ) throws -> [String: Any]? {
    var kind = "disparity"
    var info = CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, kCGImageAuxiliaryDataTypeDisparity) as? [AnyHashable: Any]
    if info == nil {
      kind = "depth"
      info = CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, kCGImageAuxiliaryDataTypeDepth) as? [AnyHashable: Any]
    }
    guard let info else {
      return nil
    }

    var depthData = try AVDepthData(fromDictionaryRepresentation: info)
    depthData = depthData.applyingExifOrientation(orientation)
    // 視差（近いほど大きい）にそろえる
    if depthData.depthDataType != kCVPixelFormatType_DisparityFloat32 {
      depthData = depthData.converting(toDepthDataType: kCVPixelFormatType_DisparityFloat32)
    }

    guard let gray = normalizedGrayImage(depthData.depthDataMap) else {
      return nil
    }
    try write(gray, to: url, type: UTType.png, quality: nil)

    return [
      "uri": url.absoluteString,
      "width": gray.width,
      "height": gray.height,
      "source": kind,
      "quality": depthData.depthDataQuality == .high ? "high" : "low",
      "accuracy": depthData.depthDataAccuracy == .absolute ? "absolute" : "relative",
    ]
  }

  /**
   Float32の視差の地図を、0〜255の灰色にする。
   外れ値で全体が暗くならないように、下と上の1%を切ってから伸ばす。読めない値（NaN）は一番遠い（黒）にする。
   */
  private static func normalizedGrayImage(_ map: CVPixelBuffer) -> CGImage? {
    CVPixelBufferLockBaseAddress(map, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }

    let width = CVPixelBufferGetWidth(map)
    let height = CVPixelBufferGetHeight(map)
    let rowBytes = CVPixelBufferGetBytesPerRow(map)
    guard let base = CVPixelBufferGetBaseAddress(map), width > 0, height > 0 else {
      return nil
    }

    var values = [Float](repeating: .nan, count: width * height)
    for y in 0..<height {
      let row = base.advanced(by: y * rowBytes).assumingMemoryBound(to: Float32.self)
      for x in 0..<width {
        values[y * width + x] = row[x]
      }
    }
    let finite = values.filter { $0.isFinite }.sorted()
    guard !finite.isEmpty else {
      return nil
    }
    let low = finite[Int(Float(finite.count - 1) * 0.01)]
    let high = finite[Int(Float(finite.count - 1) * 0.99)]
    let span = max(high - low, 1e-6)

    var bytes = [UInt8](repeating: 0, count: width * height)
    for i in 0..<values.count {
      let v = values[i]
      guard v.isFinite else { continue }
      let t = min(max((v - low) / span, 0), 1)
      bytes[i] = UInt8((t * 255).rounded())
    }

    let colorSpace = CGColorSpaceCreateDeviceGray()
    guard
      let provider = CGDataProvider(data: Data(bytes) as CFData),
      let image = CGImage(
        width: width,
        height: height,
        bitsPerComponent: 8,
        bitsPerPixel: 8,
        bytesPerRow: width,
        space: colorSpace,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
        provider: provider,
        decode: nil,
        shouldInterpolate: false,
        intent: .defaultIntent
      )
    else {
      return nil
    }
    return image
  }

  private static func write(_ image: CGImage, to url: URL, type: UTType, quality: Double?) throws {
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, type.identifier as CFString, 1, nil) else {
      throw PhotoLoadException(url.lastPathComponent)
    }
    var properties: [CFString: Any] = [:]
    if let quality {
      properties[kCGImageDestinationLossyCompressionQuality] = quality
    }
    CGImageDestinationAddImage(destination, image, properties as CFDictionary)
    guard CGImageDestinationFinalize(destination) else {
      throw PhotoLoadException(url.lastPathComponent)
    }
  }
}
