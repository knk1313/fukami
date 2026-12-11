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
 ファインダーに写り（LUT）を当てて描く（docs/capture.md）。
 カメラの映像を AVCaptureVideoDataOutput で受け取り、Core Image で LUT を当てて MTKView に描く。
 当てないときは描かずに隠し、いつもの AVCaptureVideoPreviewLayer をそのまま見せる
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

  // 以下は lock を取って触る（映像の queue と、main と、JS から届く設定の間で分け合う）
  private let lock = NSLock()
  private var lutFilter: CIFilter?
  /** シャッターが切れてから、撮り終えるまで。新しい映像を受け取らず、止めた絵のまま見せる */
  private var frozen = false
  private var latest: CIImage?
  private var drawScheduled = false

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

  /** ファインダーを止めるか。止めている間は、映像が届いても描き直さない。どのスレッドから呼んでもよい */
  func setFrozen(_ frozen: Bool) {
    lock.lock()
    self.frozen = frozen
    lock.unlock()
  }

  /**
   カメラを切り替えるときなど、前のカメラの最後の絵を消して重ね画面を隠す。
   次のカメラで映像が届いたら、captureOutput が再び表示する
   */
  func reset() {
    lock.lock()
    latest = nil
    drawScheduled = false
    lock.unlock()
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      // 待っている間に新しいカメラの映像が届いていれば隠さない
      self.lock.lock()
      let empty = self.latest == nil
      self.lock.unlock()
      if empty {
        self.view.isHidden = true
      }
    }
  }

  /**
   写りを当てないなら、重ねた画面を隠す。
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
  private var overlayActive: Bool { lutFilter != nil }

  /** 映像を受け取る必要があるか。写りを当てないときは、映像を止めて電池を使わない */
  var needsFrames: Bool {
    lock.lock()
    defer { lock.unlock() }
    return overlayActive
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    guard let pixelBuffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    lock.lock()
    let isFrozen = frozen
    let filter = lutFilter
    lock.unlock()
    // 止めている間は、止めた瞬間の絵のまま見せる
    if isFrozen { return }

    guard let filter else { return }
    filter.setValue(CIImage(cvPixelBuffer: pixelBuffer), forKey: kCIInputImageKey)
    guard let image = filter.outputImage else { return }
    lock.lock()
    latest = image
    let schedule = !drawScheduled
    drawScheduled = true
    lock.unlock()
    if schedule {
      DispatchQueue.main.async { [weak self] in
        guard let self else { return }
        // 待っている間に写りを外していたら描かない。draw() が描かずに戻ったときも次の映像で描き直せるよう、先に戻しておく
        self.lock.lock()
        let active = self.overlayActive
        self.drawScheduled = false
        self.lock.unlock()
        guard active else { return }
        self.view.isHidden = false
        self.view.draw()
      }
    }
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
