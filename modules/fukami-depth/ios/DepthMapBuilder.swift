import AVFoundation
import CoreImage
import CoreImage.CIFilterBuiltins
import ImageIO
import UniformTypeIdentifiers

/**
 深度を、写真と同じ向き・同じ縦横比の視差の地図にして書き出す（docs/depth.md）。
 - 浮動小数のまま：Float32 の生のファイル（floatUri）
 - 見るため・互換のため：8ビットの灰色のPNG（uri）。白いほど近い
 どちらも、写真の輪郭に沿って拡大する（CIEdgePreserveUpsample）
 */
enum DepthMapBuilder {
  /** 書き出す地図の長い辺の上限。写真がこれより小さければ写真の大きさにする */
  static let maxLongSide = 2048

  /** 浮動小数の深度をそのまま読むための CIContext（色空間の変換をせず RGBAf で描く） */
  private static let floatContext = CIContext(options: [
    .workingColorSpace: NSNull(),
    .outputColorSpace: NSNull(),
    .workingFormat: NSNumber(value: CIFormat.RGBAf.rawValue),
  ])

  /** 写真の向きを直す前の、端末の向きのままの視差の地図 */
  struct Disparity {
    let width: Int
    let height: Int
    /** 行優先、上から。視差（近いほど大きい）。absolute なら単位は 1/m。読めない値は NaN */
    let values: [Float]
    let absolute: Bool
    let highQuality: Bool
    /** 端末が出したのが視差（disparity）か深度（depth）か */
    let source: String

    /** AVDepthData を Float32 の視差にして読む */
    static func from(_ depthData: AVDepthData) -> Disparity? {
      let source = isDisparity(depthData.depthDataType) ? "disparity" : "depth"
      var data = depthData
      if data.depthDataType != kCVPixelFormatType_DisparityFloat32 {
        data = data.converting(toDepthDataType: kCVPixelFormatType_DisparityFloat32)
      }
      let map = data.depthDataMap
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
      return Disparity(
        width: width,
        height: height,
        values: values,
        absolute: depthData.depthDataAccuracy == .absolute,
        highQuality: depthData.depthDataQuality == .high,
        source: source
      )
    }

    private static func isDisparity(_ type: OSType) -> Bool {
      return type == kCVPixelFormatType_DisparityFloat16 || type == kCVPixelFormatType_DisparityFloat32
    }
  }

  /**
   disparity を orientation で写真の向きにそろえ、guide（向きを直した写真を縮めたもの）の輪郭に沿って
   guide と同じ大きさに拡大し、pngURL と floatURL に書く。返すのは LoadedPhoto.depth の中身
   */
  static func write(
    _ disparity: Disparity,
    stored: String,
    orientation: CGImagePropertyOrientation,
    guide: CGImage,
    pngURL: URL,
    floatURL: URL
  ) throws -> [String: Any]? {
    let finite = disparity.values.filter { $0.isFinite }.sorted()
    guard let lowest = finite.first, let highest = finite.last else {
      return nil
    }
    // PNG の 0〜1 に当てる範囲。外れ値で全体が暗くならないように、下と上の1%を切る
    let low = finite[Int(Float(finite.count - 1) * 0.01)]
    let high = finite[Int(Float(finite.count - 1) * 0.99)]
    // フィルターが 0〜1 の外を切っても値を失わないように、全体の範囲で 0〜1 にしてから拡大する
    let span = max(highest - lowest, 1e-6)
    // 読めない値（NaN）は、一番遠い値で埋める
    let normalized = disparity.values.map { $0.isFinite ? ($0 - lowest) / span : 0 }

    let width = guide.width
    let height = guide.height
    guard
      let small = makeImage(normalized, width: disparity.width, height: disparity.height),
      let upsampled = upsample(small.oriented(orientation), guide: CIImage(cgImage: guide))
    else {
      return nil
    }
    let rendered = renderRedChannel(upsampled, width: width, height: height)
    var values = [Float](repeating: 0, count: width * height)
    var drawnLow = Float.infinity
    var drawnHigh = -Float.infinity
    for i in 0..<values.count {
      let t = rendered[i]
      drawnLow = min(drawnLow, t)
      drawnHigh = max(drawnHigh, t)
      values[i] = lowest + t * span
    }
    // 元に濃淡があるのに平らになったら、描けていない。平らな深度を「深度あり」として返さない
    if highest - lowest > 1e-6, !(drawnHigh > drawnLow) {
      return nil
    }

    guard let gray = grayImage(values, width: width, height: height, low: low, high: high) else {
      return nil
    }
    try writePNG(gray, to: pngURL)
    do {
      try writeFloat(values, to: floatURL)
    } catch {
      try? FileManager.default.removeItem(at: pngURL)
      throw error
    }

    return [
      "uri": pngURL.absoluteString,
      "floatUri": floatURL.absoluteString,
      "width": width,
      "height": height,
      "min": Double(low),
      "max": Double(high),
      "source": disparity.source,
      "quality": disparity.highQuality ? "high" : "low",
      "accuracy": disparity.absolute ? "absolute" : "relative",
      "stored": stored,
      "sourceWidth": disparity.width,
      "sourceHeight": disparity.height,
    ]
  }

  /** 書き出す地図の大きさ。写真の縦横比のまま、長い辺を maxLongSide までにする */
  static func targetLongSide(photoWidth: Int, photoHeight: Int) -> Int {
    return min(max(photoWidth, photoHeight), maxLongSide)
  }

  /**
   輪郭の手がかり（または単眼推定の入力）に使う写真。
   向きを直し、書き出す地図の大きさ（長い辺 maxLongSide まで）に縮めて返す
   */
  static func makeGuide(from source: CGImageSource) -> CGImage? {
    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    let pixelWidth = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue ?? 0
    let pixelHeight = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue ?? 0
    var longSide = targetLongSide(photoWidth: pixelWidth, photoHeight: pixelHeight)
    if longSide == 0 {
      longSide = maxLongSide
    }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: longSide,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  /**
   1チャンネルの浮動小数の画像を、色空間を変換せずに Float32 の配列として読む。
   1チャンネルの形式で描けない端末があっても困らないように、4チャンネル（RGBAf）で描いて R だけを使う
   */
  static func renderRedChannel(_ image: CIImage, width: Int, height: Int) -> [Float] {
    var rgba = [Float](repeating: 0, count: width * height * 4)
    rgba.withUnsafeMutableBytes { buffer in
      floatContext.render(
        image,
        toBitmap: buffer.baseAddress!,
        rowBytes: width * 4 * MemoryLayout<Float>.size,
        bounds: CGRect(x: 0, y: 0, width: width, height: height),
        format: .RGBAf,
        colorSpace: nil
      )
    }
    var values = [Float](repeating: 0, count: width * height)
    for i in 0..<values.count {
      values[i] = rgba[i * 4]
    }
    return values
  }

  /** 1チャンネルの Float32 の画像にする。行は上から */
  private static func makeImage(_ values: [Float], width: Int, height: Int) -> CIImage? {
    let data = values.withUnsafeBufferPointer { Data(buffer: $0) }
    let image = CIImage(
      bitmapData: data,
      bytesPerRow: width * MemoryLayout<Float>.size,
      size: CGSize(width: width, height: height),
      format: .Rf,
      colorSpace: nil
    )
    return image
  }

  /**
   small を guide の大きさに拡大する。guide の明るさの境目を越えて値がにじまないようにする。
   フィルターが使えないときは、ふつうの線形の拡大にする
   */
  private static func upsample(_ small: CIImage, guide: CIImage) -> CIImage? {
    let placedSmall = small.transformed(by: CGAffineTransform(translationX: -small.extent.minX, y: -small.extent.minY))
    let extent = guide.extent
    let filter = CIFilter.edgePreserveUpsample()
    filter.inputImage = guide
    filter.smallImage = placedSmall
    if let output = filter.outputImage {
      return output.cropped(to: extent)
    }
    let sx = extent.width / placedSmall.extent.width
    let sy = extent.height / placedSmall.extent.height
    return placedSmall.samplingLinear().transformed(by: CGAffineTransform(scaleX: sx, y: sy)).cropped(to: extent)
  }

  /** 視差を、low を黒・high を白にした8ビットの灰色にする */
  private static func grayImage(_ values: [Float], width: Int, height: Int, low: Float, high: Float) -> CGImage? {
    let span = max(high - low, 1e-6)
    var bytes = [UInt8](repeating: 0, count: width * height)
    for i in 0..<values.count {
      let t = min(max((values[i] - low) / span, 0), 1)
      bytes[i] = UInt8((t * 255).rounded())
    }
    guard let provider = CGDataProvider(data: Data(bytes) as CFData) else {
      return nil
    }
    return CGImage(
      width: width,
      height: height,
      bitsPerComponent: 8,
      bitsPerPixel: 8,
      bytesPerRow: width,
      space: CGColorSpaceCreateDeviceGray(),
      bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
      provider: provider,
      decode: nil,
      shouldInterpolate: false,
      intent: .defaultIntent
    )
  }

  /** ヘッダーなしの Float32（リトルエンディアン、行優先、上から）で書く */
  private static func writeFloat(_ values: [Float], to url: URL) throws {
    let data = values.map { $0.bitPattern.littleEndian }.withUnsafeBufferPointer { Data(buffer: $0) }
    try data.write(to: url)
  }

  private static func writePNG(_ image: CGImage, to url: URL) throws {
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
      throw PhotoLoadException(url.lastPathComponent)
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else {
      throw PhotoLoadException(url.lastPathComponent)
    }
  }
}

/**
 撮ったときの深度を、写真とは別のファイルに浮動小数のまま残す。
 JPEG に埋め込む深度は、埋め込むときに8ビットに縮められることがあるため（docs/depth.md）。
 写真のファイルの隣に「名前-depth.bin」で置き、PhotoLoader が写真を読むときに使う
 */
enum DepthSidecar {
  /** ファイルの先頭の印 */
  private static let magic: [UInt8] = Array("FKD1".utf8)
  private static let headerSize = 16

  static func url(for photoURL: URL) -> URL {
    let name = photoURL.deletingPathExtension().lastPathComponent + "-depth.bin"
    return photoURL.deletingLastPathComponent().appendingPathComponent(name)
  }

  /**
   先頭16バイトに印・幅・高さ・精度・品質・種類、続けて Float32 の視差を書く。
   向きは端末の向きのまま（写真の画素と同じ）。写真の向きの情報で直すのは読む側
   */
  static func write(_ depthData: AVDepthData, for photoURL: URL) throws {
    guard let disparity = DepthMapBuilder.Disparity.from(depthData) else {
      return
    }
    var data = Data(magic)
    for value in [UInt32(disparity.width), UInt32(disparity.height)] {
      withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }
    let flags: [UInt8] = [
      disparity.absolute ? 1 : 0,
      disparity.highQuality ? 1 : 0,
      disparity.source == "disparity" ? 1 : 0,
      0,
    ]
    data.append(contentsOf: flags)
    disparity.values.map { $0.bitPattern.littleEndian }.withUnsafeBufferPointer { data.append(Data(buffer: $0)) }
    try data.write(to: url(for: photoURL))
  }

  /** photoURL の隣の深度を読む。なければ、または形が合わなければ nil */
  static func read(for photoURL: URL) -> DepthMapBuilder.Disparity? {
    guard let data = try? Data(contentsOf: url(for: photoURL)), data.count >= headerSize else {
      return nil
    }
    let bytes = [UInt8](data)
    guard Array(bytes[0..<4]) == magic else {
      return nil
    }
    let width = Int(readUInt32(bytes, at: 4))
    let height = Int(readUInt32(bytes, at: 8))
    // 壊れたファイルで、かけ算があふれて止まらないように、大きさの上限を先に見る
    guard width > 0, height > 0, width <= 16384, height <= 16384,
      bytes.count == headerSize + width * height * 4
    else {
      return nil
    }
    var values = [Float](repeating: .nan, count: width * height)
    for i in 0..<values.count {
      values[i] = Float(bitPattern: readUInt32(bytes, at: headerSize + i * 4))
    }
    return DepthMapBuilder.Disparity(
      width: width,
      height: height,
      values: values,
      absolute: bytes[12] == 1,
      highQuality: bytes[13] == 1,
      source: bytes[14] == 1 ? "disparity" : "depth"
    )
  }

  static func remove(for photoURL: URL) {
    try? FileManager.default.removeItem(at: url(for: photoURL))
  }

  private static func readUInt32(_ bytes: [UInt8], at offset: Int) -> UInt32 {
    return UInt32(bytes[offset])
      | UInt32(bytes[offset + 1]) << 8
      | UInt32(bytes[offset + 2]) << 16
      | UInt32(bytes[offset + 3]) << 24
  }
}
