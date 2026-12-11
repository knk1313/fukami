import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/**
 読み込んだ写真（LoadedPhoto）を、撮る画面で選んだ縦横比に、真ん中から切る（docs/capture.md）。
 深度（PNG と Float32 のファイル）も、写真と同じ割合の範囲で切る。切った後のファイルは新しく書き、元のファイルは消す
 */
enum PhotoCropper {
  static func crop(_ photo: [String: Any], ratio: Double, into directory: URL) throws -> [String: Any] {
    guard
      let uriString = photo["uri"] as? String, let photoURL = URL(string: uriString),
      let width = (photo["width"] as? NSNumber)?.intValue, let height = (photo["height"] as? NSNumber)?.intValue
    else {
      throw PhotoLoadException("photo")
    }
    let rect = cropRect(width: width, height: height, ratio: ratio)
    // 切る必要がなければ、そのまま返す
    if rect.width == width && rect.height == height {
      return photo
    }
    guard
      let source = CGImageSourceCreateWithURL(photoURL as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary),
      let cropped = image.cropping(to: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height))
    else {
      throw PhotoLoadException(photoURL.lastPathComponent)
    }
    let id = UUID().uuidString
    let croppedURL = directory.appendingPathComponent("\(id).jpg")
    // 読み込みと同じく、色の解像度を落とさないよう最高品質で書く
    try write(cropped, to: croppedURL, type: .jpeg, quality: 1.0)

    var result = photo
    result["uri"] = croppedURL.absoluteString
    result["width"] = cropped.width
    result["height"] = cropped.height
    if let depth = photo["depth"] as? [String: Any] {
      // 深度が切れなくても、写真は切ったまま、深度なしで返す（ずれた深度を使わないため）
      if let croppedDepth = try? cropDepth(depth, ratio: ratio, into: directory, id: id) {
        result["depth"] = croppedDepth
      } else {
        result.removeValue(forKey: "depth")
      }
      for key in ["uri", "floatUri"] {
        if let value = depth[key] as? String, let url = URL(string: value) {
          removeIfOwned(url, directory: directory)
        }
      }
    }
    removeIfOwned(photoURL, directory: directory)
    return result
  }

  /** src/render/lookShader.ts の cropRect と同じ切り方。長い辺 ÷ 短い辺が ratio になるように、真ん中から切る */
  static func cropRect(width: Int, height: Int, ratio: Double) -> (x: Int, y: Int, width: Int, height: Int) {
    let landscape = width >= height
    let long = landscape ? width : height
    let short = landscape ? height : width
    let cropShort = min(short, Int((Double(long) / ratio).rounded()))
    let cropLong = min(long, Int((Double(cropShort) * ratio).rounded()))
    let w = landscape ? cropLong : cropShort
    let h = landscape ? cropShort : cropLong
    return (Int((Double(width - w) / 2).rounded()), Int((Double(height - h) / 2).rounded()), w, h)
  }

  private static func cropDepth(_ depth: [String: Any], ratio: Double, into directory: URL, id: String) throws -> [String: Any] {
    guard
      let pngString = depth["uri"] as? String, let pngURL = URL(string: pngString),
      let floatString = depth["floatUri"] as? String, let floatURL = URL(string: floatString),
      let width = (depth["width"] as? NSNumber)?.intValue, let height = (depth["height"] as? NSNumber)?.intValue
    else {
      throw PhotoLoadException("depth")
    }
    let rect = cropRect(width: width, height: height, ratio: ratio)

    guard
      let source = CGImageSourceCreateWithURL(pngURL as CFURL, nil),
      let gray = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let croppedGray = gray.cropping(to: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height))
    else {
      throw PhotoLoadException(pngURL.lastPathComponent)
    }
    let newPNG = directory.appendingPathComponent("\(id)-depth.png")
    try write(croppedGray, to: newPNG, type: .png, quality: nil)

    // Float32 の行優先の並びから、切る範囲の行と列だけを写す
    let data = try Data(contentsOf: floatURL)
    let stride = MemoryLayout<Float32>.size
    guard data.count == width * height * stride else {
      try? FileManager.default.removeItem(at: newPNG)
      throw PhotoLoadException(floatURL.lastPathComponent)
    }
    var out = Data(capacity: rect.width * rect.height * stride)
    for y in rect.y..<(rect.y + rect.height) {
      let start = (y * width + rect.x) * stride
      out.append(data.subdata(in: start..<(start + rect.width * stride)))
    }
    let newFloat = directory.appendingPathComponent("\(id)-depth.f32")
    do {
      try out.write(to: newFloat)
    } catch {
      try? FileManager.default.removeItem(at: newPNG)
      throw error
    }

    var result = depth
    result["uri"] = newPNG.absoluteString
    result["floatUri"] = newFloat.absoluteString
    result["width"] = rect.width
    result["height"] = rect.height
    return result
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

  /** アプリのキャッシュ（directory）の中のファイルだけを消す */
  private static func removeIfOwned(_ url: URL, directory: URL) {
    let base = directory.standardizedFileURL.resolvingSymlinksInPath().path + "/"
    let target = url.standardizedFileURL.resolvingSymlinksInPath().path
    guard url.isFileURL, target.hasPrefix(base) else { return }
    try? FileManager.default.removeItem(at: url)
  }
}
