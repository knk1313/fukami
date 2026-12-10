import CoreImage
import CoreML
import CryptoKit
import ExpoModulesCore
import Foundation
import ImageIO

/**
 写真だけから深度を推定するモデル（Issue #5、docs/mono-depth.md）。
 Depth Anything V2 Small を Apple が Core ML に変換したもの（Apache-2.0）を使う。
 アプリには入れず、使う人が選んだときに一度だけ落とし、端末の中でコンパイルして置いておく。
 落とすのはモデルだけで、写真と深度は端末の外に出さない
 */
enum MonoDepthModel {
  /** 落とすモデルの版（Hugging Face のコミット）。変えるときは、files の SHA256 も合わせて直す */
  static let revision = "cfef6f6f2a70783dedc0bfae40cecbc2052285d3"
  private static let packageName = "DepthAnythingV2SmallF16.mlpackage"
  private static let baseURL = "https://huggingface.co/apple/coreml-depth-anything-v2-small/resolve"

  /**
   パッケージの中のファイル。sha256 は Hugging Face のファイルの頁に出ている値。
   nil のものは中身を確かめない（数百バイトの目録だけ。壊れていればコンパイルで失敗する）
   */
  private static let files: [(path: String, sha256: String?)] = [
    ("Manifest.json", nil),
    ("Data/com.apple.CoreML/model.mlmodel", "44ac97a3efcfd52113183fb2862ff59cd0368e9ec2e30a90a54980dd11407042"),
    ("Data/com.apple.CoreML/weights/weight.bin", "fa60d9b6a155734f59029ebb882fd54e549bfaee3539c1a9cbd2cbbab64a0fed"),
  ]

  private static let lock = NSLock()
  private static var cached: MLModel?

  /** コンパイルしたモデルの置き場所。キャッシュと違い iOS に消されないが、バックアップには入れない */
  private static func modelsDirectory() throws -> URL {
    let base = try FileManager.default.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    return base.appendingPathComponent("fukami/models", isDirectory: true)
  }

  private static func compiledURL() throws -> URL {
    return try modelsDirectory().appendingPathComponent(
      "DepthAnythingV2SmallF16-\(revision.prefix(7)).mlmodelc", isDirectory: true)
  }

  /** モデルを落としてコンパイルし終えているか */
  static func isReady() -> Bool {
    guard let url = try? compiledURL() else { return false }
    return FileManager.default.fileExists(atPath: url.path)
  }

  /**
   モデルを落とし、端末の中でコンパイルして置く。すでにあれば何もしない。
   途中で失敗したら、落としかけのファイルは残さない
   */
  static func download() async throws {
    if isReady() { return }
    let fileManager = FileManager.default
    let work = fileManager.temporaryDirectory.appendingPathComponent("fukami-model-\(UUID().uuidString)", isDirectory: true)
    defer { try? fileManager.removeItem(at: work) }
    let package = work.appendingPathComponent(packageName, isDirectory: true)

    for file in files {
      guard let remote = URL(string: "\(baseURL)/\(revision)/\(packageName)/\(file.path)") else {
        throw MonoDepthException("モデルの場所が正しくありません")
      }
      let (temporary, response) = try await URLSession.shared.download(from: remote)
      let target = package.appendingPathComponent(file.path)
      try fileManager.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
      try fileManager.moveItem(at: temporary, to: target)
      guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
        throw MonoDepthException("モデルを落とせませんでした（\(file.path)）")
      }
      if let expected = file.sha256, try sha256(of: target) != expected {
        throw MonoDepthException("落としたモデルの中身が合いません（\(file.path)）")
      }
    }

    let compiled = try await MLModel.compileModel(at: package)
    defer { try? fileManager.removeItem(at: compiled) }
    let directory = try modelsDirectory()
    // 前の版のモデルは要らないので、置き場所ごと作り直す
    try? fileManager.removeItem(at: directory)
    try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
    var destination = try compiledURL()
    try fileManager.moveItem(at: compiled, to: destination)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try? destination.setResourceValues(values)
  }

  /** コンパイル済みのモデルを読む。2回目からは読んだものを使い回す */
  static func load() throws -> MLModel {
    lock.lock()
    defer { lock.unlock() }
    if let cached { return cached }
    guard isReady() else {
      throw MonoDepthException("深度を推定するモデルが、まだありません")
    }
    let url = try compiledURL()
    let configuration = MLModelConfiguration()
    configuration.computeUnits = .all
    do {
      let model = try MLModel(contentsOf: url, configuration: configuration)
      cached = model
      return model
    } catch {
      // 壊れたモデルを残すと、落とし直せなくなる。消して、次はもう一度落とせるようにする
      try? FileManager.default.removeItem(at: url)
      throw MonoDepthException("モデルを読めませんでした。もう一度落としてください")
    }
  }

  /** 大きなファイルを、全部をメモリに載せずに SHA256 にする */
  private static func sha256(of url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hasher = SHA256()
    while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
      hasher.update(data: chunk)
    }
    return hasher.finalize().map { String(format: "%02x", $0) }.joined()
  }
}

/**
 深度のない写真に、写真から推定した深度を付ける。
 結果は、撮った深度と同じ形（DepthMapBuilder）で書き出す。accuracy は relative（前後の順だけが正しい）
 */
enum MonoDepthEstimator {
  /**
   モデルの入力の大きさ（横×縦）。写真の縦横比に関わらず、この大きさに引き伸ばして渡す
   （Hugging Face の Swift の見本と同じ。縦長の写真で縮めるか余白を足すかは、実機で比べる）
   */
  static let inputSize = CGSize(width: 518, height: 392)

  /**
   photoURL（向きを直した写真。loadPhotoAsync が書き出したもの）から深度を推定し、directory に書き出す。
   返すのは LoadedPhoto.depth の中身
   */
  static func estimate(photoURL: URL, into directory: URL) throws -> [String: Any] {
    guard let source = CGImageSourceCreateWithURL(photoURL as CFURL, nil) else {
      throw PhotoLoadException(photoURL.lastPathComponent)
    }
    // 推定の入力と、拡大の手がかりの両方に使う写真。向きを直し、書き出す地図の大きさまで縮める
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let pixelWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
    let pixelHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
    var longSide = DepthMapBuilder.targetLongSide(photoWidth: pixelWidth, photoHeight: pixelHeight)
    if longSide == 0 {
      longSide = DepthMapBuilder.maxLongSide
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: longSide,
    ]
    guard let guide = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
      throw PhotoLoadException(photoURL.lastPathComponent)
    }

    let model = try MonoDepthModel.load()
    let context = CIContext()
    let input = try inputBuffer(guide, context: context)
    let output = try model.prediction(from: MLDictionaryFeatureProvider(dictionary: ["image": MLFeatureValue(pixelBuffer: input)]))
    guard let depthBuffer = output.featureValue(for: "depth")?.imageBufferValue else {
      throw MonoDepthException("モデルが深度を返しませんでした")
    }
    let disparity = readDisparity(depthBuffer)

    let id = UUID().uuidString
    guard
      let depth = try DepthMapBuilder.write(
        disparity,
        stored: "estimated",
        orientation: .up,
        guide: guide,
        pngURL: directory.appendingPathComponent("\(id)-depth.png"),
        floatURL: directory.appendingPathComponent("\(id)-depth.f32")
      )
    else {
      throw MonoDepthException("推定した深度が平らで、ぼけに使えませんでした")
    }
    return depth
  }

  /** 写真を、モデルの入力の大きさの 32ARGB の画素の入れ物に描く */
  private static func inputBuffer(_ image: CGImage, context: CIContext) throws -> CVPixelBuffer {
    var buffer: CVPixelBuffer?
    let status = CVPixelBufferCreate(
      kCFAllocatorDefault,
      Int(inputSize.width),
      Int(inputSize.height),
      kCVPixelFormatType_32ARGB,
      nil,
      &buffer
    )
    guard status == kCVReturnSuccess, let buffer else {
      throw MonoDepthException("推定の入力を作れませんでした")
    }
    let photo = CIImage(cgImage: image)
    let scaled = photo.transformed(
      by: CGAffineTransform(
        scaleX: inputSize.width / photo.extent.width,
        y: inputSize.height / photo.extent.height
      ))
    context.render(scaled, to: buffer)
    return buffer
  }

  /**
   モデルの出力（1チャンネルの画像）を、視差として読む。
   Depth Anything の出力は、近いほど大きい相対の値（画像ごとに最大が1になるように割ってある）
   */
  private static func readDisparity(_ buffer: CVPixelBuffer) -> DepthMapBuilder.Disparity {
    let width = CVPixelBufferGetWidth(buffer)
    let height = CVPixelBufferGetHeight(buffer)
    // 画素の形式（16ビットの浮動小数など）によらずに読めるように、Core Image で Float32 に描いて R だけを使う
    var rgba = [Float](repeating: 0, count: width * height * 4)
    let context = CIContext(options: [
      .workingColorSpace: NSNull(),
      .outputColorSpace: NSNull(),
      .workingFormat: NSNumber(value: CIFormat.RGBAf.rawValue),
    ])
    rgba.withUnsafeMutableBytes { bytes in
      context.render(
        CIImage(cvPixelBuffer: buffer),
        toBitmap: bytes.baseAddress!,
        rowBytes: width * 4 * MemoryLayout<Float>.size,
        bounds: CGRect(x: 0, y: 0, width: width, height: height),
        format: .RGBAf,
        colorSpace: nil
      )
    }
    var values = [Float](repeating: .nan, count: width * height)
    for i in 0..<values.count {
      values[i] = rgba[i * 4]
    }
    return DepthMapBuilder.Disparity(
      width: width,
      height: height,
      values: values,
      absolute: false,
      highQuality: false,
      source: "disparity"
    )
  }
}

final class MonoDepthException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    param
  }
}
