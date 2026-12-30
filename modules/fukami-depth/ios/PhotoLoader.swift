import AVFoundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

/**
 写真のファイルを、アプリで扱いやすい形にする。
 - 写真：EXIFの向きを画素に反映したJPEG（向きの情報に頼らずに描けるように）
 - 深度：写真と同じ向きの視差の地図。Float32 のファイルと、8ビットの灰色のPNG（白いほど近い）。
   撮ったときに残した浮動小数の深度があればそれを、なければ写真に埋め込まれた深度を使う（docs/depth.md）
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

    let id = UUID().uuidString
    let photoURL = directory.appendingPathComponent("\(id).jpg")
    let width: Int
    let height: Int
    let isJpeg = CGImageSourceGetType(source) == (UTType.jpeg.identifier as CFString)
    // すでに正立した JPEG なら、再圧縮して画質を落とさずにそのまま写す
    if isJpeg && orientation == .up && pixelWidth > 0 && pixelHeight > 0 {
      try FileManager.default.copyItem(at: url, to: photoURL)
      width = pixelWidth
      height = pixelHeight
    } else {
      let upright = try decodeUpright(source: source, orientation: orientation, pixelWidth: pixelWidth, pixelHeight: pixelHeight, name: url.lastPathComponent)
      // 中間のファイルで色の解像度（4:2:0）や細かいディテールを落とさないよう、最高品質（1.0・4:4:4）で書く
      try write(upright, to: photoURL, type: UTType.jpeg, quality: 1.0)
      width = upright.width
      height = upright.height
    }

    var result: [String: Any] = [
      "uri": photoURL.absoluteString,
      "width": width,
      "height": height,
    ]
    // 深度が壊れていても、色の変換は当てられるように、写真だけを返す
    if let depth = try? extractDepth(source: source, photoURL: url, orientation: orientation, to: directory, id: id) {
      result["depth"] = depth
    }
    // 撮ったときに残した浮動小数の深度は、書き出したら要らないので、キャッシュに溜めない
    FukamiFiles.removeIfOwned(DepthSidecar.url(for: url), directory: directory)
    return result
  }

  /**
   RAWと、同時に撮った普通の写真から、アプリで扱う写真を作る。
   - 写真：RAWを現像したもの（RawDeveloper）
   - 深度：普通の写真に埋め込まれた深度を、load と同じ形にしたもの
   普通の写真は深度を取るためだけに使い、終わったらRAWと一緒に消す（写真の元はRAWだけにする）。
   現像に失敗したときは、撮った1枚を失わないよう、普通の写真を load と同じく読んで返す（docs/raw.md）
   */
  static func loadRaw(rawURL: URL, processedURL: URL, into directory: URL) throws -> [String: Any] {
    // 現像に失敗しても、大きなRAWと普通の写真がキャッシュに残らないようにする
    defer {
      for url in [processedURL, rawURL] {
        FukamiFiles.removeIfOwned(DepthSidecar.url(for: url), directory: directory)
        FukamiFiles.removeIfOwned(url, directory: directory)
      }
    }
    let id = UUID().uuidString
    let photoURL = directory.appendingPathComponent("\(id).jpg")
    let developed: RawDeveloper.Developed
    do {
      developed = try RawDeveloper.develop(rawURL: rawURL, to: photoURL)
    } catch {
      try? FileManager.default.removeItem(at: photoURL)
      // RAWで撮れなかったときと同じく、普通の写真を元にして続ける。普通の写真も読めなければ、現像の誤りを返す。
      // 元のファイルは、読み終えた後で defer が消す
      NSLog("[fukami] RAW development failed, using the processed photo instead: %@", String(describing: error))
      guard let fallback = try? load(url: processedURL, into: directory) else {
        throw error
      }
      return fallback
    }

    var result: [String: Any] = [
      "uri": photoURL.absoluteString,
      "width": developed.width,
      "height": developed.height,
      "fromRaw": true,
    ]
    // 白より明るい光を収めたときは、ぼけを集める前に元の光へ戻せるように、曲線の値を渡す
    if let headroom = developed.headroom {
      result["highlight"] = [
        "knee": Double(RawDeveloper.Settings.highlightKnee),
        "headroom": Double(headroom),
      ]
    }
    // 深度は普通の写真から取る。普通の写真になければ、RAWに付いていないかも見る。
    // 深度が壊れていても、RAWの写真だけで仕上げられるようにする
    for url in [processedURL, rawURL] {
      if let depth = try? extractDepth(fileURL: url, to: directory, id: id) {
        result["depth"] = depth
        break
      }
    }

    return result
  }

  /** ファイルの向きを読んでから extractDepth を呼ぶ。深度がなければ nil */
  private static func extractDepth(fileURL: URL, to directory: URL, id: String) throws -> [String: Any]? {
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil) else {
      return nil
    }
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let orientationValue = (properties[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: orientationValue) ?? .up
    return try extractDepth(source: source, photoURL: fileURL, orientation: orientation, to: directory, id: id)
  }

  /**
   深度を、写真と同じ向きの視差の地図にして書き出す（DepthMapBuilder）。
   撮ったときに浮動小数のまま残した深度（DepthSidecar）があればそれを使い、なければ写真に埋め込まれた深度を使う
   */
  private static func extractDepth(
    source: CGImageSource,
    photoURL: URL,
    orientation: CGImagePropertyOrientation,
    to directory: URL,
    id: String
  ) throws -> [String: Any]? {
    // 浮動小数の深度は、アプリのキャッシュに撮った写真の隣にだけある
    let sidecar = FukamiFiles.isOwned(photoURL, directory: directory) ? DepthSidecar.read(for: photoURL) : nil
    guard let disparity = sidecar ?? embeddedDisparity(source) else {
      return nil
    }
    // 輪郭の手がかりにする写真。向きを直し、書き出す地図の大きさまで縮める
    guard let guide = DepthMapBuilder.makeGuide(from: source) else {
      return nil
    }
    return try DepthMapBuilder.write(
      disparity,
      stored: sidecar != nil ? "float" : "embedded",
      orientation: orientation,
      guide: guide,
      pngURL: directory.appendingPathComponent("\(id)-depth.png"),
      floatURL: directory.appendingPathComponent("\(id)-depth.f32")
    )
  }

  /** 写真に埋め込まれた視差（なければ深度）。向きは写真の画素のまま */
  private static func embeddedDisparity(_ source: CGImageSource) -> DepthMapBuilder.Disparity? {
    let info =
      CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, kCGImageAuxiliaryDataTypeDisparity) as? [AnyHashable: Any]
      ?? CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, kCGImageAuxiliaryDataTypeDepth) as? [AnyHashable: Any]
    guard let info, let depthData = try? AVDepthData(fromDictionaryRepresentation: info) else {
      return nil
    }
    return DepthMapBuilder.Disparity.from(depthData)
  }

  /** 元の大きさのまま、向きを画素に反映して読む */
  private static func decodeUpright(
    source: CGImageSource,
    orientation: CGImagePropertyOrientation,
    pixelWidth: Int,
    pixelHeight: Int,
    name: String
  ) throws -> CGImage {
    // すでに正立していれば、サムネイル経路を通さずにそのままフル解像度で読む
    if orientation == .up {
      let options: [CFString: Any] = [kCGImageSourceShouldCacheImmediately: true]
      if let full = CGImageSourceCreateImageAtIndex(source, 0, options as CFDictionary) {
        return full
      }
    }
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
      throw PhotoLoadException(name)
    }
    return upright
  }

  static func write(_ image: CGImage, to url: URL, type: UTType, quality: Double?) throws {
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
