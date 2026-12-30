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
    /**
     白より明るい光を、現像の途中で残す量（CIRAWFilter の extendedDynamicRangeAmount、0〜2）。
     残した明るさは、書き出す前に白へなだらかに収める。0で、これまでどおり白で切る
     */
    static let extendedRange: Float = 1
    /** この明るさ（光の量、0〜1）より上を、白へなだらかに収める */
    static let highlightKnee: Float = 0.6
  }

  /**
   白より明るい光を、白へなだらかに収める。
   RGB の一番明るい値 m が knee を越えたら、拡張 Reinhard の曲線で、画像の一番明るい値 headroom を1に、knee では傾き1でつなぐ。
   RGB は同じ割合で下げるので、色相と色の濃さは変えない（白へ抜けるのは LUT のロールオフが受け持つ）
   */
  private static let shoulderKernel: CIColorKernel? = {
    // カーネルは Shoulder.ci.metal にあり、FukamiDepthKernels.bundle の default.metallib に入る（FukamiDepth.podspec）
    let bundles = [Bundle.main, Bundle(for: BundleToken.self)]
    // 読めないときは、収めずに書き出す（白で切る）。気づけるように、記録に残す
    guard
      let url = bundles.lazy.compactMap({ $0.url(forResource: "FukamiDepthKernels", withExtension: "bundle") }).first,
      let library = Bundle(url: url)?.url(forResource: "default", withExtension: "metallib"),
      let data = try? Data(contentsOf: library)
    else {
      NSLog("[fukami] default.metallib for FukamiDepthKernels was not found")
      return nil
    }
    do {
      return try CIColorKernel(functionName: "fukamiShoulder", fromMetalLibraryData: data)
    } catch {
      NSLog("[fukami] Couldn’t load the fukamiShoulder kernel: %@", String(describing: error))
      return nil
    }
  }()

  /** このモジュールのバンドルを探すための目印 */
  private final class BundleToken {}

  /** 現像とハイライトの計算に使い回す CIContext。途中の計算は光の量（リニア）で行う */
  private static let context = CIContext(options: [
    .workingColorSpace: CGColorSpace(name: CGColorSpace.extendedLinearSRGB) as Any
  ])

  /** 現像した写真の大きさ */
  struct Developed {
    let width: Int
    let height: Int
    /** 白へ収めたときの、画像の一番明るい値（光の量）。収めなかったら nil */
    let headroom: CGFloat?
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
    filter.extendedDynamicRangeAmount = Settings.extendedRange
    guard let image = filter.outputImage, let srgb = CGColorSpace(name: CGColorSpace.sRGB) else {
      throw PhotoLoadException(rawURL.lastPathComponent)
    }
    // シェーダーとLUTは sRGB として計算するので、sRGB で書き出す（docs/raw.md）

    // 白より明るく残った光を、白へなだらかに収める（白で切ると、空や光の当たった肌が平らに飛ぶため）
    let (shaped, headroom) = rolledOff(image, context: context)
    // 左上が原点になるように動かす（JPEGに書くときに余白が出ないように）
    let placed = shaped.transformed(by: CGAffineTransform(translationX: -shaped.extent.minX, y: -shaped.extent.minY))

    // 中間のファイルで色の解像度（4:2:0）や細かいディテールを落とさないよう、最高品質（1.0・4:4:4）で書く
    let options: [CIImageRepresentationOption: Any] = [
      CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): 1.0
    ]
    try context.writeJPEGRepresentation(of: placed, to: url, colorSpace: srgb, options: options)
    return Developed(width: Int(placed.extent.width.rounded()), height: Int(placed.extent.height.rounded()), headroom: headroom)
  }

  /**
   画像の一番明るい値が1を越えていれば、白へなだらかに収める。越えていなければ、そのまま返す。
   収めたときだけ、使った headroom も返す
   */
  private static func rolledOff(_ image: CIImage, context: CIContext) -> (image: CIImage, headroom: CGFloat?) {
    guard Settings.extendedRange > 0, let kernel = shoulderKernel else { return (image, nil) }
    let headroom = brightest(image, context: context)
    let knee = CGFloat(Settings.highlightKnee)
    guard headroom > 1.001 else { return (image, nil) }
    guard let shaped = kernel.apply(extent: image.extent, arguments: [image, knee, headroom]) else { return (image, nil) }
    return (shaped, headroom)
  }

  /**
   画像の一番明るい値（RGB のうち一番大きい値、光の量）。
   小さく縮めてから測るので、点のような強い光（金属の反射など）だけで値が跳ねにくい。測れないときは1
   */
  private static func brightest(_ image: CIImage, context: CIContext) -> CGFloat {
    let longSide = max(image.extent.width, image.extent.height)
    guard longSide > 0 else { return 1 }
    let small = image.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: min(1, 512 / longSide)])
    let maximum = small.applyingFilter("CIAreaMaximum", parameters: [kCIInputExtentKey: CIVector(cgRect: small.extent)])
    var pixel = [Float](repeating: 0, count: 4)
    // 色空間を nil にして、作業の色空間（リニア）の値のまま読む
    context.render(maximum, toBitmap: &pixel, rowBytes: 16, bounds: CGRect(origin: maximum.extent.origin, size: CGSize(width: 1, height: 1)), format: .RGBAf, colorSpace: nil)
    let value = CGFloat(max(pixel[0], pixel[1], pixel[2]))
    // 拡張の量が1のとき、明るさの余裕は数倍ほど。測り違いで暗くなりすぎないように上限を置く
    return value.isFinite ? min(value, 16) : 1
  }
}
