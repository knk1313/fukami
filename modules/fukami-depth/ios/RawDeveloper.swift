import CoreImage
import ImageIO

/**
 RAW（DNG）を現像して、アプリで扱うJPEGにする。
 iPhoneが普通の写真にかける仕上げ（局所的なトーンの持ち上げ、シャープ）を外し、写りは LUT とぼけで作る前提にする。
 */
enum RawDeveloper {
  /**
   現像の設定。値は CIRAWFilter の範囲（0〜1）。
   ノイズの低減は既定のままにする。外すと、暗い所のざらつきが目立つため
   */
  enum Settings {
    /** 暗い所と明るい所を部分ごとに持ち上げる処理（iPhoneのHDRらしい見た目のもと）。0で外す */
    static let localToneMap: Float = 0
    /** 輪郭を立たせる処理。0で外す */
    static let sharpness: Float = 0
    /** 細かい模様を強める処理。0で外す */
    static let detail: Float = 0
  }

  /** 現像した写真の大きさ */
  struct Developed {
    let width: Int
    let height: Int
  }

  /**
   rawURL の DNG を現像し、向きを直した sRGB の JPEG を url に書く。
   向きは DNG に入っている向きを CIRAWFilter が反映する
   */
  static func develop(rawURL: URL, to url: URL) throws -> Developed {
    guard let filter = CIRAWFilter(imageURL: rawURL) else {
      throw PhotoLoadException(rawURL.lastPathComponent)
    }
    if filter.isLocalToneMapSupported {
      filter.localToneMapAmount = Settings.localToneMap
    }
    if filter.isSharpnessSupported {
      filter.sharpnessAmount = Settings.sharpness
    }
    if filter.isDetailSupported {
      filter.detailAmount = Settings.detail
    }
    guard let image = filter.outputImage, let srgb = CGColorSpace(name: CGColorSpace.sRGB) else {
      throw PhotoLoadException(rawURL.lastPathComponent)
    }
    // 左上が原点になるように動かす（JPEGに書くときに余白が出ないように）
    let placed = image.transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))

    // シェーダーとLUTは sRGB として計算するので、sRGB で書き出す（docs/raw.md）
    let context = CIContext(options: [.workingColorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB) as Any])
    let options: [CIImageRepresentationOption: Any] = [
      CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 0.95
    ]
    try context.writeJPEGRepresentation(of: placed, to: url, colorSpace: srgb, options: options)
    return Developed(width: Int(placed.extent.width.rounded()), height: Int(placed.extent.height.rounded()))
  }
}
