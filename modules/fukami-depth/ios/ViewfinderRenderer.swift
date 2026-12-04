import AVFoundation
import ExpoModulesCore
import CoreImage
import CoreImage.CIFilterBuiltins
import MetalKit

/** ファインダーに当てる LUT。size×size×size 個の RGB（r が一番速く変わる、.cube と同じ並び）。JS から渡す */
struct ViewfinderLut: Record {
  @Field var size: Int = 0
  @Field var data: [Double] = []
}

/**
 ファインダーに写り（LUT）とゼブラを重ねて描き、ヒストグラムを数える（docs/capture.md）。
 カメラの映像を AVCaptureVideoDataOutput で受け取り、Core Image で LUT とゼブラを当てて MTKView に描く。
 どちらも当てないときは描かずに隠し、いつもの AVCaptureVideoPreviewLayer をそのまま見せる
 */
final class ViewfinderRenderer: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, MTKViewDelegate {
  let output = AVCaptureVideoDataOutput()
  let queue = DispatchQueue(label: "fukami.viewfinder")
  /** 写りを当てた映像を描く画面。描いていないときは隠す */
  let view: MTKView

  private let device: MTLDevice?
  private let commandQueue: MTLCommandQueue?
  private let context: CIContext
  private let sRGB = CGColorSpace(name: CGColorSpace.sRGB)!

  /** ヒストグラムの段の数 */
  static let histogramBins = 64
  /** ヒストグラムを知らせる間隔（秒） */
  private static let histogramInterval: CFTimeInterval = 0.2
  /** 白とびと見なす明るさ（8ビットの Y） */
  private static let clipLevel = 250
  /** ゼブラを出す明るさ（表示の明るさで0〜1） */
  private static let zebraLevel: Float = 0.95

  // 以下は lock を取って触る（映像の queue と、main と、JS から届く設定の間で分け合う）
  private let lock = NSLock()
  private var lutFilter: CIFilter?
  private var zebraEnabled = false
  private var histogramEnabled = false
  /** シャッターが切れてから、撮り終えるまで。新しい映像を受け取らず、止めた絵のまま見せる */
  private var frozen = false
  /** ヒストグラムを数えたら、main の上で呼ぶ。bins は段ごとの割合、clipped は白とびの割合 */
  private var histogramHandler: (([Double], Double) -> Void)?
  private var latest: CIImage?
  private var drawScheduled = false
  // 以下は映像の queue の上だけで触る
  private var lastHistogram: CFTimeInterval = 0

  override init() {
    let device = MTLCreateSystemDefaultDevice()
    self.device = device
    commandQueue = device?.makeCommandQueue()
    if let device {
      context = CIContext(mtlDevice: device, options: [.cacheIntermediates: false])
    } else {
      context = CIContext(options: [.cacheIntermediates: false])
    }
    view = MTKView(frame: .zero, device: device)
    super.init()
    view.framebufferOnly = false
    view.isPaused = true
    view.enableSetNeedsDisplay = false
    view.colorPixelFormat = .bgra8Unorm
    // 写真の上下の余白は透かし、previewLayer と同じく後ろの面の色を見せる
    view.isOpaque = false
    view.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
    view.isHidden = true
    view.delegate = self

    // ファインダーに描くだけなので、写真の大きさではなく、画面に出す大きさの映像で受け取る。
    // 自分で決めるには、先に自動の決め方を切る（切らずに決めると AVFoundation が例外を投げ、アプリが落ちる）。
    // それでも受け付けない環境では、自動の大きさのまま受け取る
    try? FukamiObjC.tryBlock {
      self.output.automaticallyConfiguresOutputBufferDimensions = false
      self.output.deliversPreviewSizedOutputBuffers = true
    }
    output.alwaysDiscardsLateVideoFrames = true
    // 受け付けない形式を頼むと例外になるので、受け止めて端末の既定の形式のまま受け取る
    try? FukamiObjC.tryBlock {
      self.output.videoSettings = [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
      ]
    }
    output.setSampleBufferDelegate(self, queue: queue)
  }

  /** 描けるか。Metal のない環境（シミュレーターの一部）では描かない */
  var available: Bool { device != nil && commandQueue != nil }

  /**
   当てる LUT を変える。nil なら当てない。どのスレッドから呼んでもよい。
   大きさや数が合わない LUT は当てない
   */
  func setLut(_ lut: ViewfinderLut?) {
    var filter: CIFilter?
    if let lut, lut.size >= 2, lut.data.count == lut.size * lut.size * lut.size * 3 {
      // Core Image の色の立方体は RGBA の Float32 なので、A に1を足して並べ直す
      let count = lut.size * lut.size * lut.size
      var rgba = [Float](repeating: 1, count: count * 4)
      for i in 0..<count {
        rgba[i * 4] = Float(lut.data[i * 3])
        rgba[i * 4 + 1] = Float(lut.data[i * 3 + 1])
        rgba[i * 4 + 2] = Float(lut.data[i * 3 + 2])
      }
      let cube = CIFilter.colorCubeWithColorSpace()
      cube.cubeDimension = Float(lut.size)
      cube.cubeData = rgba.withUnsafeBufferPointer { Data(buffer: $0) }
      // LUT は sRGB の値で作っているので、sRGB に直してから引く
      cube.colorSpace = sRGB
      filter = cube
    }
    lock.lock()
    lutFilter = filter
    lock.unlock()
    hideIfIdle()
  }

  /** ゼブラを出すか。どのスレッドから呼んでもよい */
  func setZebra(_ enabled: Bool) {
    lock.lock()
    zebraEnabled = enabled
    lock.unlock()
    hideIfIdle()
  }

  /** ファインダーを止めるか。止めている間は、映像が届いても描き直さず、数え直さない。どのスレッドから呼んでもよい */
  func setFrozen(_ frozen: Bool) {
    lock.lock()
    self.frozen = frozen
    lock.unlock()
  }

  /** ヒストグラムを数えるか。どのスレッドから呼んでもよい */
  func setHistogram(_ enabled: Bool) {
    lock.lock()
    histogramEnabled = enabled
    lock.unlock()
  }

  /** ヒストグラムを数えたときに呼ぶものを決める。main の上で呼ぶ */
  func setHistogramHandler(_ handler: (([Double], Double) -> Void)?) {
    lock.lock()
    histogramHandler = handler
    lock.unlock()
  }

  /**
   写りもゼブラも当てないなら、重ねた画面を隠す。
   出すのは、当てた映像が届いてから（captureOutput）。届かないうちに、黒い画面で previewLayer を隠さないため
   */
  private func hideIfIdle() {
    lock.lock()
    let idle = !overlayActive
    if idle {
      latest = nil
    }
    lock.unlock()
    if idle {
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        // 待っている間に、また当てていたら隠さない
        self.lock.lock()
        let stillIdle = !self.overlayActive
        self.lock.unlock()
        if stillIdle {
          self.view.isHidden = true
        }
      }
    }
  }

  /** 重ねた画面に描くものがあるか。lock を取ってから読む */
  private var overlayActive: Bool { lutFilter != nil || zebraEnabled }

  /** 映像を受け取る必要があるか。何も当てず、数えもしないときは、映像を止めて電池を使わない */
  var needsFrames: Bool {
    lock.lock()
    defer { lock.unlock() }
    return overlayActive || histogramEnabled
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    lock.lock()
    let isFrozen = frozen
    let filter = lutFilter
    let zebra = zebraEnabled
    let histogram = histogramEnabled
    let handler = histogramHandler
    lock.unlock()
    // 止めている間は、止めた瞬間の絵のまま見せる
    if isFrozen { return }

    if histogram, let handler {
      let now = CACurrentMediaTime()
      if now - lastHistogram >= Self.histogramInterval, let counted = Self.countHistogram(pixelBuffer) {
        lastHistogram = now
        DispatchQueue.main.async {
          handler(counted.bins, counted.clipped)
        }
      }
    }

    guard filter != nil || zebra else { return }
    let input = CIImage(cvPixelBuffer: pixelBuffer)
    var image = input
    if let filter {
      filter.setValue(input, forKey: kCIInputImageKey)
      guard let output = filter.outputImage else { return }
      image = output
    }
    if zebra {
      // 白とびは、写りを当てる前の映像で調べる（写りで明るさを変えても、撮れる明るさは変わらないため）
      image = Self.zebra(over: image, from: input)
    }
    lock.lock()
    latest = image
    let schedule = !drawScheduled
    drawScheduled = true
    lock.unlock()
    if schedule {
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        // 待っている間に、写りもゼブラも外していたら描かない
        self.lock.lock()
        let active = self.overlayActive
        if !active {
          self.drawScheduled = false
        }
        self.lock.unlock()
        guard active else { return }
        // draw() が描かずに戻ったときも、次の映像で描き直せるように、先に戻しておく
        self.lock.lock()
        self.drawScheduled = false
        self.lock.unlock()
        self.view.isHidden = false
        self.view.draw()
      }
    }
  }

  /**
   Y（明るさ）の面から、ヒストグラムと白とびの割合を数える。
   画面の明るさの分布を見るだけなので、縦横とも4画素おきに数える
   */
  private static func countHistogram(_ pixelBuffer: CVPixelBuffer) -> (bins: [Double], clipped: Double)? {
    guard CVPixelBufferGetPlaneCount(pixelBuffer) >= 1 else { return nil }
    CVPixelBufferLockBaseAddress(pixelBuffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(pixelBuffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(pixelBuffer, 0) else { return nil }
    let width = CVPixelBufferGetWidthOfPlane(pixelBuffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(pixelBuffer, 0)
    let bytesPerRow = CVPixelBufferGetBytesPerRowOfPlane(pixelBuffer, 0)
    let pixels = base.assumingMemoryBound(to: UInt8.self)
    let shift = 8 - Int(log2(Double(histogramBins)))
    var counts = [Int](repeating: 0, count: histogramBins)
    var clipped = 0
    var total = 0
    for y in stride(from: 0, to: height, by: 4) {
      let row = pixels + y * bytesPerRow
      for x in stride(from: 0, to: width, by: 4) {
        let value = Int(row[x])
        counts[value >> shift] += 1
        if value >= clipLevel {
          clipped += 1
        }
        total += 1
      }
    }
    guard total > 0 else { return nil }
    // 届ける量を減らすため、割合を4桁に丸める
    let bins = counts.map { (Double($0) / Double(total) * 10_000).rounded() / 10_000 }
    return (bins, Double(clipped) / Double(total))
  }

  /**
   source の明るい所（表示の明るさで zebraLevel 以上）に、斜めの縞を image の上に重ねる。
   source と image は同じ大きさ（写りは大きさを変えない）
   */
  private static func zebra(over image: CIImage, from source: CIImage) -> CIImage {
    let extent = source.extent
    // Core Image の中の値は明るさに比例するので、画面の明るさ（sRGB）に直してから、明るさを取り出して比べる
    let display = CIFilter.linearToSRGBToneCurve()
    display.inputImage = source
    let luma = CIFilter.colorMatrix()
    luma.inputImage = display.outputImage
    let weights = CIVector(x: 0.2126, y: 0.7152, z: 0.0722, w: 0)
    luma.rVector = weights
    luma.gVector = weights
    luma.bVector = weights
    luma.aVector = CIVector(x: 0, y: 0, z: 0, w: 1)
    let threshold = CIFilter.colorThreshold()
    threshold.inputImage = luma.outputImage
    threshold.threshold = zebraLevel
    guard let mask = threshold.outputImage?.cropped(to: extent) else { return image }

    let stripes = CIFilter.stripesGenerator()
    stripes.color0 = CIColor(red: 0, green: 0, blue: 0, alpha: 0.7)
    stripes.color1 = CIColor(red: 0, green: 0, blue: 0, alpha: 0)
    // 縞の太さは、映像の短い辺の1%ほど
    stripes.width = Float(max(4, min(extent.width, extent.height) / 100))
    guard let pattern = stripes.outputImage?
      .transformed(by: CGAffineTransform(rotationAngle: .pi / 4))
      .cropped(to: extent)
    else { return image }

    let blend = CIFilter.blendWithMask()
    blend.inputImage = pattern.composited(over: image)
    blend.backgroundImage = image
    blend.maskImage = mask
    return blend.outputImage?.cropped(to: extent) ?? image
  }

  func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

  /** main の上で呼ばれる。最後に届いた映像を、縦横比を保ち、画面いっぱいに（はみ出す分は切って）真ん中に描く（previewLayer の resizeAspectFill と同じ） */
  func draw(in view: MTKView) {
    lock.lock()
    let image = latest
    drawScheduled = false
    lock.unlock()
    guard let image, let commandQueue, let drawable = view.currentDrawable,
      let commandBuffer = commandQueue.makeCommandBuffer()
    else { return }
    let size = view.drawableSize
    let extent = image.extent
    guard extent.width > 0, extent.height > 0, size.width > 0, size.height > 0 else { return }
    let scale = max(size.width / extent.width, size.height / extent.height)
    let fitted = image
      .transformed(by: CGAffineTransform(translationX: -extent.minX, y: -extent.minY))
      .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
    let offset = CGAffineTransform(
      translationX: (size.width - extent.width * scale) / 2,
      y: (size.height - extent.height * scale) / 2
    )
    let bounds = CGRect(origin: .zero, size: size)
    let composed = fitted.transformed(by: offset).composited(over: CIImage(color: .clear).cropped(to: bounds))
    let destination = CIRenderDestination(
      width: Int(size.width),
      height: Int(size.height),
      pixelFormat: view.colorPixelFormat,
      commandBuffer: commandBuffer,
      mtlTextureProvider: { drawable.texture }
    )
    destination.colorSpace = sRGB
    // 描けなかったときは、空の画面を出さずに前の画面のままにする
    guard (try? context.startTask(toRender: composed, to: destination)) != nil else { return }
    commandBuffer.present(drawable)
    commandBuffer.commit()
  }
}
