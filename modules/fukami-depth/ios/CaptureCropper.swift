import CoreGraphics
import CoreVideo
import Foundation
import ImageIO

/**
 撮った写真のファイルを、撮影の情報（EXIF）と深度を残したまま、真ん中から切る。写真のライブラリに残すためのもの（docs/capture.md）。
 アプリの中で扱う写真（LoadedPhoto）を切る PhotoCropper と違い、向きは画素に反映せず、元のファイルの向きの情報のまま残す
 */
enum CaptureCropper {
  enum Failure: Error {
    case unreadable
    case unwritable
  }

  /** ratio は、向きを直した後の幅 ÷ 高さ。元のファイルは変えない */
  static func crop(_ url: URL, ratio: Double, to output: URL) throws {
    guard ratio.isFinite, ratio > 0,
      let source = CGImageSourceCreateWithURL(url as CFURL, nil), let type = CGImageSourceGetType(source),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { throw Failure.unreadable }
    var properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any] ?? [:]
    // EXIF の向き 5〜8 は縦横が入れ替わるので、画素の並びでの比に直す
    let orientation = (properties[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
    let pixelRatio = orientation >= 5 ? 1 / ratio : ratio
    let rect = centered(width: image.width, height: image.height, ratio: pixelRatio)
    guard let cropped = image.cropping(to: CGRect(x: rect.x, y: rect.y, width: rect.width, height: rect.height)),
      let destination = CGImageDestinationCreateWithURL(output as CFURL, type, 1, nil)
    else { throw Failure.unwritable }

    // 前の大きさを書いた情報が残らないようにする
    if var exif = properties[kCGImagePropertyExifDictionary] as? [CFString: Any] {
      exif[kCGImagePropertyExifPixelXDimension] = rect.width
      exif[kCGImagePropertyExifPixelYDimension] = rect.height
      exif.removeValue(forKey: kCGImagePropertyExifSubjectArea)
      properties[kCGImagePropertyExifDictionary] = exif
    }
    properties.removeValue(forKey: kCGImagePropertyPixelWidth)
    properties.removeValue(forKey: kCGImagePropertyPixelHeight)
    properties[kCGImageDestinationLossyCompressionQuality] = 0.95
    CGImageDestinationAddImage(destination, cropped, properties as CFDictionary)
    for kind in [kCGImageAuxiliaryDataTypeDisparity, kCGImageAuxiliaryDataTypeDepth] {
      if let info = CGImageSourceCopyAuxiliaryDataInfoAtIndex(source, 0, kind) as? [CFString: Any],
        let croppedInfo = cropAuxiliary(info, ratio: pixelRatio)
      {
        CGImageDestinationAddAuxiliaryDataInfo(destination, kind, croppedInfo as CFDictionary)
      }
    }
    guard CGImageDestinationFinalize(destination) else { throw Failure.unwritable }
  }

  /** 幅 ÷ 高さが ratio になるように、真ん中から最大の大きさで切る */
  static func centered(width: Int, height: Int, ratio: Double) -> (x: Int, y: Int, width: Int, height: Int) {
    let w = max(1, min(width, Int((Double(height) * ratio).rounded())))
    let h = max(1, min(height, Int((Double(w) / ratio).rounded())))
    return (Int((Double(width - w) / 2).rounded()), Int((Double(height - h) / 2).rounded()), w, h)
  }

  /** 写真と同じ割合の範囲で、深度の地図を切る。知らない形式なら nil（ずれた深度を残さない） */
  private static func cropAuxiliary(_ info: [CFString: Any], ratio: Double) -> [CFString: Any]? {
    guard let data = info[kCGImageAuxiliaryDataInfoData] as? Data,
      var description = info[kCGImageAuxiliaryDataInfoDataDescription] as? [CFString: Any],
      let width = (description[kCGImagePropertyWidth] as? NSNumber)?.intValue,
      let height = (description[kCGImagePropertyHeight] as? NSNumber)?.intValue,
      let rowBytes = (description[kCGImagePropertyBytesPerRow] as? NSNumber)?.intValue,
      let format = (description[kCGImagePropertyPixelFormat] as? NSNumber)?.uint32Value,
      width > 0, height > 0, let size = bytesPerPixel(format), rowBytes >= width * size, data.count >= rowBytes * (height - 1) + width * size
    else { return nil }
    let rect = centered(width: width, height: height, ratio: ratio)
    var out = Data(capacity: rect.width * rect.height * size)
    for y in rect.y..<(rect.y + rect.height) {
      let start = data.startIndex + y * rowBytes + rect.x * size
      out.append(data[start..<(start + rect.width * size)])
    }
    description[kCGImagePropertyWidth] = rect.width
    description[kCGImagePropertyHeight] = rect.height
    description[kCGImagePropertyBytesPerRow] = rect.width * size
    var result = info
    result[kCGImageAuxiliaryDataInfoData] = out
    result[kCGImageAuxiliaryDataInfoDataDescription] = description
    return result
  }

  private static func bytesPerPixel(_ format: OSType) -> Int? {
    switch format {
    case kCVPixelFormatType_OneComponent8: return 1
    case kCVPixelFormatType_DepthFloat16, kCVPixelFormatType_DisparityFloat16: return 2
    case kCVPixelFormatType_DepthFloat32, kCVPixelFormatType_DisparityFloat32: return 4
    default: return nil
    }
  }
}
