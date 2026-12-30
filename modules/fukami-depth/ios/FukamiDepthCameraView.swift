import AVFoundation
import ExpoModulesCore
import ImageIO

/**
 深度つきで撮るカメラの画面。背面と前面のカメラを切り替えられ、端末を持つ向きで撮る（docs/capture.md）。
 撮った写真のJPEGには、深度（取れるカメラなら）が埋め込まれる。埋め込みは8ビットに縮められることがあるので、
 浮動小数の深度を写真の隣にも残す（DepthSidecar）。取り出すのは PhotoLoader の仕事。
 RAWで撮れるカメラでは、RAW（DNG）と普通の写真（JPEG）を1回で一緒に撮る。写真の元はRAWにし、普通の写真は深度を取るためだけに使う（docs/raw.md）
 */
class FukamiDepthCameraView: ExpoView, AVCapturePhotoCaptureDelegate {
  let onCameraReady = EventDispatcher()
  let onCameraError = EventDispatcher()
  /** 長押しでピントと露出を固定しているか。触って合わせたときと、カメラを立ち上げ直したときに知らせる */
  let onCameraStatus = EventDispatcher()
  /** ファインダーの映像の比と、端末の傾き。JS が、撮れる写真と同じ形の枠を作るのに使う */
  let onCameraFrame = EventDispatcher()

  private let session = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "fukami.depth-camera")
  private let photoOutput = AVCapturePhotoOutput()
  private let previewLayer: AVCaptureVideoPreviewLayer
  /** 写り（LUT）を当てたファインダー。当てるときだけ、previewLayer の上に重ねて描く（ViewfinderRenderer.swift） */
  private let viewfinder = ViewfinderRenderer()
  /** 端末とカメラごとのセンサーの向きに合わせる（iPhone 17 の前面カメラなど）。main の上で触る */
  private var rotationCoordinator: AnyObject?
  private var previewRotationObservation: NSKeyValueObservation?
  private var captureRotationObservation: NSKeyValueObservation?
  /** 今の角度と、その角度を出したカメラ。main の上で触る（sessionQueue 用の写しは下にある） */
  private var rotationDevice: AVCaptureDevice?
  private var previewAngle: CGFloat = 90
  private var captureAngle: CGFloat = 90
  private var frameSent = false
  // 以下は sessionQueue の上だけで触る
  /** startSession を一度でも呼んだか。権限の確認前に setPosition から設定を始めないため */
  private var started = false
  /** 画面に出ていてカメラを動かすべき状態か */
  private var shouldRun = false
  private var configured = false
  /** 画面と端末の向きから決めた角度（main の previewAngle・captureAngle の写し）。接続し直すときや撮影時に使う */
  private var previewRotationAngle: CGFloat = 90
  private var captureRotationAngle: CGFloat = 90
  private var depthEnabled = false
  private var raw: RawChoice?
  /** RAWで撮れなかったときの、AVFoundation の理由。以後は深度を優先して、普通の写真だけで撮る */
  private var rawFailure: String?
  private var pending: [Int64: PendingCapture] = [:]
  /** 使っているカメラ。設定が終わるまでは nil */
  private var device: AVCaptureDevice?
  /** 触って合わせるピントと露出の指定（CameraControls.swift） */
  private var controls = CameraControlState()
  /** ファインダーに写りを当てるための映像を、セッションにつなげたか */
  private var viewfinderConnected = false
  /** つないでいるカメラの入力。切り替えるときに外す */
  private var input: AVCaptureDeviceInput?
  /** 折りたたみの機種を開いているか（半開きを含む）。前面のカメラを選ぶのに使う */
  private var unfolded = false
  /** 開閉の後で、前面のカメラをまだつなぎ直していないか */
  private var frontCameraStale = false
  /** 使うカメラの向き。JS の facing で変わる */
  private var position: AVCaptureDevice.Position = .back
  /** 表示の倍率（1× が広角）。JS の zoom で変わる */
  private var zoom: Double = 1
  /** 撮るときのフラッシュ。JS の flash で変わる。カメラが受け付けないときは光らせない */
  private var flashMode: AVCaptureDevice.FlashMode = .off

  /** 撮るRAWの形式 */
  private struct RawChoice {
    let format: OSType
    /** proraw：Apple ProRAW（何枚かを合成したRAW）、bayer：センサーの値そのままのRAW */
    let kind: String
  }

  /** 撮影中の1枚。RAWと普通の写真は別々に届くので、両方が届くまで持っておく */
  private final class PendingCapture {
    let promise: Promise
    /** RAWも頼んだ撮影か */
    let usedRaw: Bool
    /** RAWで撮れるカメラなのに、RAWで撮れずに普通の写真だけで撮ったときの理由 */
    let rawSkipped: String?
    var processedURL: URL?
    var rawURL: URL?
    var hasDepth = false
    var failure: String?

    init(promise: Promise, usedRaw: Bool, rawSkipped: String?) {
      self.promise = promise
      self.usedRaw = usedRaw
      self.rawSkipped = rawSkipped
    }

    func removeFiles() {
      for url in [processedURL, rawURL].compactMap({ $0 }) {
        try? FileManager.default.removeItem(at: url)
        DepthSidecar.remove(for: url)
      }
    }
  }

  required init(appContext: AppContext? = nil) {
    previewLayer = AVCaptureVideoPreviewLayer(session: session)
    super.init(appContext: appContext)
    clipsToBounds = true
    previewLayer.videoGravity = .resizeAspectFill
    layer.addSublayer(previewLayer)
    addSubview(viewfinder.view)
    if #unavailable(iOS 17.0) {
      // 横向きのまま180度回すと、大きさが変わらず layoutSubviews が呼ばれないので、端末の向きの知らせでも合わせる
      UIDevice.current.beginGeneratingDeviceOrientationNotifications()
      NotificationCenter.default.addObserver(
        self, selector: #selector(deviceOrientationChanged), name: UIDevice.orientationDidChangeNotification, object: nil)
    }
    if #available(iOS 27.1, *) {
      addInteraction(
        UIHingeInteraction { [weak self] _, update in
          guard let status = update.hinge?.status, status != .unknown else { return }
          self?.setUnfolded(status != .closed)
        })
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    // 大きさが変わるとき（フィルターの切り出しで、ファインダーの幅が変わるとき）に、
    // CALayer の暗黙のアニメーションで、片側から広がったり縮んだりしないよう、動きを付けずに合わせる
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    previewLayer.frame = bounds
    CATransaction.commit()
    viewfinder.view.frame = bounds
    if #unavailable(iOS 17.0) {
      applyInterfaceOrientation()
    }
  }

  /// 撮る画面が、仕上げる画面の裏に隠れている間は false。ビューを作り直さずに、カメラだけを止め、戻ったらすぐ動かす
  private var active = true

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      if active { start() }
    } else {
      stopSession()
    }
  }

  /// 画面に出ていないとき、または隠れている間に、カメラを止める。ビューも設定も、そのまま残す
  func setActive(_ value: Bool) {
    guard value != active else { return }
    active = value
    if value {
      if window != nil { start() }
    } else {
      stopSession()
    }
  }

  private func stopSession() {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.shouldRun = false
      if self.session.isRunning {
        self.session.stopRunning()
      }
    }
  }

  private func start() {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      startSession()
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
        if granted {
          self?.startSession()
        } else {
          self?.emitError("Camera access is turned off. Turn it on in the Settings app.")
        }
      }
    default:
      emitError("Camera access is turned off. Turn it on in the Settings app.")
    }
  }

  private func startSession() {
    // 前に撮って止めたままのファインダーを、動かし直す
    unfreezeViewfinder()
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.started = true
      self.shouldRun = true
      if !self.configured {
        guard self.configure() else { return }
      } else if let device = self.device {
        // 画面に戻ってきたとき。止めている間に、ほかのアプリがカメラの設定を変えていることがあるので、当て直す
        CameraControls.applyAll(device, self.controls)
        self.applyZoom(device)
        self.emitStatus()
      }
      if !self.session.isRunning {
        self.session.startRunning()
      }
    }
  }

  /**
   sessionQueue の上で呼ぶ。position のカメラをつなぎ、深度・RAW・ファインダーの写りを選び直す。
   カメラを切り替えるときも、これを呼び直す（前のカメラと、ファインダーの映像の出力は外してから、つなぎ直す）
   */
  private func configure() -> Bool {
    let front = position == .front
    guard let choice = front ? DepthCameraDevices.bestFrontCamera(unfolded: unfolded) : DepthCameraDevices.bestBackCamera() else {
      emitError(front ? "The front camera wasn’t found" : "The back camera wasn’t found")
      return false
    }
    session.beginConfiguration()
    session.sessionPreset = .photo
    // つなぎ直しの途中で失敗しても、前のカメラのまま動いている扱いにしない
    configured = false
    device = nil
    if let input {
      session.removeInput(input)
      self.input = nil
    }
    // 映像の出力をつなぐと深度やRAWを出せなくなるかは、カメラごとに違うので、外してから確かめ直す。
    // 前のカメラの最後の絵が重なったまま残らないよう、重ね画面も消しておく
    if viewfinderConnected {
      session.removeOutput(viewfinder.output)
      viewfinderConnected = false
    }
    viewfinder.reset()
    do {
      let input = try AVCaptureDeviceInput(device: choice.device)
      let needsOutput = !session.outputs.contains(photoOutput)
      guard session.canAddInput(input), !needsOutput || session.canAddOutput(photoOutput) else {
        session.commitConfiguration()
        emitError("Couldn’t set up the camera")
        return false
      }
      session.addInput(input)
      self.input = input
      if needsOutput {
        session.addOutput(photoOutput)
      }
    } catch {
      session.commitConfiguration()
      emitError("Couldn’t open the camera: \(error.localizedDescription)")
      return false
    }
    // 深度とRAWを出せるかは、入力と出力をつないだ後でないとわからない
    rawFailure = nil
    configureDepthAndRaw()
    connectViewfinder()
    if depthEnabled {
      selectLargestDepthFormat(choice.device)
    }
    photoOutput.maxPhotoQualityPrioritization = .quality
    session.commitConfiguration()
    configured = true
    device = choice.device
    // 触って合わせた所と固定は、前のカメラのものなので忘れる
    controls = CameraControlState()
    // 設定が終わる前に JS から届いた指定を、ここでまとめて当てる
    CameraControls.applyAll(choice.device, controls)
    applyZoom(choice.device)
    let pointOfInterest = CameraControls.pointOfInterestSupported(choice.device)

    let enabled = depthEnabled
    let rawKind = raw?.kind ?? "none"
    let deviceName = choice.device.localizedName
    let depthFormat = depthEnabled ? Self.describe(choice.device.activeDepthDataFormat) : nil
    let viewfinderSupported = viewfinderConnected
    let zoomOptions = Self.zoomOptions(choice.device)
    let flashModes = photoOutput.supportedFlashModes.map { $0 == .on ? "on" : $0 == .auto ? "auto" : "off" }
    let facingName = front ? "front" : "back"
    emitStatus()
    let readyDevice = choice.device
    DispatchQueue.main.async { [weak self] in
      self?.setupRotation(for: readyDevice)
      var event: [String: Any] = [
        "depthSupported": enabled,
        "rawFormat": rawKind,
        "device": deviceName,
        "pointOfInterest": pointOfInterest,
        "viewfinderLutSupported": viewfinderSupported,
        "facing": facingName,
        "zoomOptions": zoomOptions,
        "flashModes": flashModes,
      ]
      if let depthFormat {
        event["depthFormat"] = depthFormat
      }
      self?.onCameraReady(event)
    }
    return true
  }

  /** 開閉が変わったら、前面のカメラを、使っている画面の側へつなぎ直す。背面のカメラは同じものを使い続ける */
  private func setUnfolded(_ value: Bool) {
    sessionQueue.async { [weak self] in
      guard let self, value != self.unfolded else { return }
      self.unfolded = value
      self.frontCameraStale = self.started && self.position == .front
      self.refreshFrontCamera()
    }
  }

  /** sessionQueue の上で呼ぶ。開閉で変わった前面のカメラをつなぎ直す。撮っている途中なら、撮り終えたときにもう一度呼ばれる */
  private func refreshFrontCamera() {
    guard frontCameraStale, pending.isEmpty else { return }
    frontCameraStale = false
    guard position == .front else { return }
    if configure(), shouldRun, !session.isRunning {
      session.startRunning()
    }
  }

  /** 使うカメラの向き（"back" か "front"）。変わったら、カメラをつなぎ直す */
  func setPosition(_ value: String) {
    let next: AVCaptureDevice.Position = value == "front" ? .front : .back
    sessionQueue.async { [weak self] in
      guard let self, next != self.position else { return }
      self.position = next
      // まだ起動していなければ、最初の startSession で next のカメラが選ばれる
      guard self.started else { return }
      if self.configure(), self.shouldRun, !self.session.isRunning {
        self.session.startRunning()
      }
    }
  }

  /** 表示の倍率（1× が広角、0.5× が超広角）。カメラが受け付ける範囲に収めて当てる */
  func setZoom(_ value: Double) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.zoom = value
      if let device = self.device {
        self.applyZoom(device)
      }
    }
  }

  /** 撮るときのフラッシュ（"off"、"auto"、"on"） */
  func setFlash(_ value: String) {
    let mode: AVCaptureDevice.FlashMode = value == "on" ? .on : value == "auto" ? .auto : .off
    sessionQueue.async { [weak self] in
      self?.flashMode = mode
    }
  }

  /** sessionQueue の上で呼ぶ。zoom を、カメラの videoZoomFactor に直して当てる */
  private func applyZoom(_ device: AVCaptureDevice) {
    let factor = min(max(CGFloat(zoom) * Self.wideZoomFactor(device), device.minAvailableVideoZoomFactor), device.maxAvailableVideoZoomFactor)
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      try FukamiObjC.tryBlock {
        device.videoZoomFactor = factor
      }
    } catch {
      // 受け付けないときは、今の倍率のまま撮る
    }
  }

  /**
   表示の 1×（広角）に当たる videoZoomFactor。超広角を含む仮想のカメラでは、倍率 1 が超広角なので、広角へ切り替わる倍率になる
   */
  private static func wideZoomFactor(_ device: AVCaptureDevice) -> CGFloat {
    if #available(iOS 18.0, *) {
      let multiplier = device.displayVideoZoomFactorMultiplier
      if multiplier > 0 {
        return 1 / multiplier
      }
    }
    if device.isVirtualDevice, device.constituentDevices.first?.deviceType == .builtInUltraWideCamera,
      let factor = device.virtualDeviceSwitchOverVideoZoomFactors.first
    {
      return CGFloat(truncating: factor)
    }
    return 1
  }

  /**
   選べる表示の倍率（1×、2×、0.5× のうち、今の設定で受け付けるもの）。
   深度を出しているときは、超広角に切り替わらないことがあり、そのときは 0.5× を出さない
   */
  private static func zoomOptions(_ device: AVCaptureDevice) -> [Double] {
    let base = wideZoomFactor(device)
    return [1, 2, 0.5].filter { value in
      let factor = CGFloat(value) * base
      return factor >= device.minAvailableVideoZoomFactor - 0.001 && factor <= device.maxAvailableVideoZoomFactor + 0.001
    }
  }

  /**
   sessionQueue の上、設定の途中で呼ぶ。
   ProRAW を有効にすると深度を出せなくなる機種では、深度を優先して ProRAW をやめ、センサーの値そのままのRAWを探す。
   どちらのRAWもなければ、今までどおり普通の写真だけで撮る
   */
  private func configureDepthAndRaw() {
    let depthWithoutProRaw = photoOutput.isDepthDataDeliverySupported
    var chosen: RawChoice?
    do {
      try FukamiObjC.tryBlock {
        if self.photoOutput.isAppleProRAWSupported {
          self.photoOutput.isAppleProRAWEnabled = true
          if depthWithoutProRaw && !self.photoOutput.isDepthDataDeliverySupported {
            self.photoOutput.isAppleProRAWEnabled = false
          }
        }
        let formats = self.photoOutput.availableRawPhotoPixelFormatTypes
        if self.photoOutput.isAppleProRAWEnabled,
          let format = formats.first(where: { AVCapturePhotoOutput.isAppleProRAWPixelFormat($0) })
        {
          chosen = RawChoice(format: format, kind: "proraw")
        } else {
          if self.photoOutput.isAppleProRAWEnabled {
            self.photoOutput.isAppleProRAWEnabled = false
          }
          if let format = self.photoOutput.availableRawPhotoPixelFormatTypes.first(where: {
            AVCapturePhotoOutput.isBayerRAWPixelFormat($0)
          }) {
            chosen = RawChoice(format: format, kind: "bayer")
          }
        }
      }
    } catch {
      chosen = nil
      // 途中で止まっても、ProRAW が有効のまま残って深度を出せなくならないようにする
      try? FukamiObjC.tryBlock {
        if self.photoOutput.isAppleProRAWEnabled {
          self.photoOutput.isAppleProRAWEnabled = false
        }
      }
    }
    raw = chosen
    depthEnabled = photoOutput.isDepthDataDeliverySupported
    photoOutput.isDepthDataDeliveryEnabled = depthEnabled
    // 調べるための記録。RAWが出ない理由を、実機のログで確かめる（docs/raw.md）
    let formatNames = photoOutput.availableRawPhotoPixelFormatTypes.map {
      AVCapturePhotoOutput.isAppleProRAWPixelFormat($0) ? "proraw" : AVCapturePhotoOutput.isBayerRAWPixelFormat($0) ? "bayer" : "other"
    }
    NSLog(
      "[fukami] device=%@ proRawSupported=%d proRawEnabled=%d rawFormats=%@ depthSupported=%d chosen=%@",
      (session.inputs.first as? AVCaptureDeviceInput)?.device.localizedName ?? "?", photoOutput.isAppleProRAWSupported, photoOutput.isAppleProRAWEnabled,
      formatNames.joined(separator: ","), photoOutput.isDepthDataDeliverySupported, chosen?.kind ?? "none")
  }

  /**
   sessionQueue の上、設定の途中で呼ぶ。写りを当てたファインダーのために、映像の出力をつなぐ。
   つないだことで深度やRAWを出せなくなる機種では、写真を優先して、つながない（ファインダーに写りは当たらない）
   */
  private func connectViewfinder() {
    let output = viewfinder.output
    guard viewfinder.available, session.canAddOutput(output) else { return }
    let depthBefore = photoOutput.isDepthDataDeliverySupported
    let proRawBefore = photoOutput.isAppleProRAWSupported
    let rawFormatsBefore = photoOutput.availableRawPhotoPixelFormatTypes.count
    session.addOutput(output)
    if (depthBefore && !photoOutput.isDepthDataDeliverySupported)
      || (proRawBefore && !photoOutput.isAppleProRAWSupported)
      || photoOutput.availableRawPhotoPixelFormatTypes.count < rawFormatsBefore
    {
      session.removeOutput(output)
      // つないだときに AVFoundation が深度や ProRAW を切っていることがあるので、外した後で選び直す
      configureDepthAndRaw()
      return
    }
    if let connection = output.connection(with: .video) {
      // 前面のカメラは、いつものファインダーと同じく、鏡に映したように左右を返して見せる
      if connection.isVideoMirroringSupported {
        connection.automaticallyAdjustsVideoMirroring = false
        connection.isVideoMirrored = position == .front
      }
      // 写りもゼブラもヒストグラムも使わないときは、映像を止めて電池を使わない
      connection.isEnabled = viewfinder.needsFrames
    }
    viewfinderConnected = true
  }

  /** ファインダーに当てる写り（LUT）。nil なら当てない */
  func setViewfinderLut(_ lut: ViewfinderLut?) {
    viewfinder.setLut(lut)
    updateViewfinderFrames()
  }

  /** 写りを当てないときは、映像を止めて電池を使わない */
  private func updateViewfinderFrames() {
    sessionQueue.async { [weak self] in
      guard let self, self.viewfinderConnected else { return }
      self.viewfinder.output.connection(with: .video)?.isEnabled = self.viewfinder.needsFrames
    }
  }

  /**
   sessionQueue の上、設定の途中で呼ぶ。深度の形式を、今の写真の形式で選べるうち一番大きい浮動小数の深度にする。
   何も選ばないと、端末が決めた既定の形式（小さいことがある）で撮られる（docs/depth.md）
   */
  private func selectLargestDepthFormat(_ device: AVCaptureDevice) {
    let candidates = device.activeFormat.supportedDepthDataFormats.filter {
      let type = CMFormatDescriptionGetMediaSubType($0.formatDescription)
      return type == kCVPixelFormatType_DepthFloat16 || type == kCVPixelFormatType_DepthFloat32
    }
    // 大きいものを先に。同じ大きさなら Float32 を先に
    let best = candidates.max { a, b in
      let da = CMVideoFormatDescriptionGetDimensions(a.formatDescription)
      let db = CMVideoFormatDescriptionGetDimensions(b.formatDescription)
      if da.width * da.height != db.width * db.height {
        return da.width * da.height < db.width * db.height
      }
      return CMFormatDescriptionGetMediaSubType(a.formatDescription) == kCVPixelFormatType_DepthFloat16
    }
    guard let best, device.activeDepthDataFormat != best else { return }
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      // 選べない組み合わせでは例外になるので、受け止めて既定の形式のまま撮る
      try FukamiObjC.tryBlock {
        device.activeDepthDataFormat = best
      }
    } catch {
      // 既定の形式のまま撮る
    }
  }

  /**
   画面の (x, y)（この画面の左上からの点）に、ピントと露出を合わせる。lock なら、合わせた後で固定する。
   lock でなければ、前の固定を外して、合わせ続ける
   */
  func focus(atX x: Double, y: Double, lock: Bool) {
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      let converted = self.previewLayer.captureDevicePointConverted(fromLayerPoint: CGPoint(x: x, y: y))
      // 念のため、0〜1の外は端に寄せる
      let point = CGPoint(x: min(max(converted.x, 0), 1), y: min(max(converted.y, 0), 1))
      self.sessionQueue.async {
        self.controls.point = point
        self.controls.locked = lock
        if let device = self.device {
          CameraControls.updatePoint(device, self.controls)
        }
        self.emitStatus()
      }
    }
  }

  /** sessionQueue の上で呼ぶ。長押しで固定しているかを知らせる */
  private func emitStatus() {
    guard device != nil else { return }
    let status = CameraControls.status(controls)
    DispatchQueue.main.async { [weak self] in
      self?.onCameraStatus(status)
    }
  }

  /** 深度の形式を「DepthFloat16 768×576」のように書く（実機で確かめるため） */
  private static func describe(_ format: AVCaptureDevice.Format?) -> String? {
    guard let format else { return nil }
    let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
    let names: [OSType: String] = [
      kCVPixelFormatType_DepthFloat16: "DepthFloat16",
      kCVPixelFormatType_DepthFloat32: "DepthFloat32",
      kCVPixelFormatType_DisparityFloat16: "DisparityFloat16",
      kCVPixelFormatType_DisparityFloat32: "DisparityFloat32",
    ]
    let type = CMFormatDescriptionGetMediaSubType(format.formatDescription)
    return "\(names[type] ?? String(type)) \(dims.width)×\(dims.height)"
  }

  func takePicture(promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self, self.configured, self.session.isRunning else {
        promise.reject(CameraNotReadyException())
        return
      }
      if let connection = self.photoOutput.connection(with: .video) {
        Self.rotate(connection, to: self.captureRotationAngle)
      }

      if let raw = self.raw, self.rawFailure == nil {
        guard let failure = self.capture(promise: promise, raw: raw.format, rawSkipped: nil) else {
          return
        }
        self.retryWithoutRaw(promise: promise, rawFailure: failure)
        return
      }
      let rawSkipped = self.raw != nil ? self.rawFailure : nil
      if let failure = self.capture(promise: promise, raw: nil, rawSkipped: rawSkipped) {
        promise.reject(CaptureFailedException(failure))
      }
    }
  }

  /**
   sessionQueue の上で呼ぶ。RAWも頼んだ撮影が失敗したので、RAWなしで撮り直す。
   撮り直せたときだけ、RAWを受け付けない組み合わせ（深度と一緒など）だったとみなし、以後は深度を優先して普通の写真だけで撮る。
   撮り直しも失敗したら、RAWのせいではないので、RAWはやめずに失敗を返す
   */
  private func retryWithoutRaw(promise: Promise, rawFailure: String) {
    if let failure = capture(promise: promise, raw: nil, rawSkipped: rawFailure) {
      unfreezeViewfinder()
      promise.reject(CaptureFailedException(failure))
      return
    }
    self.rawFailure = rawFailure
  }

  /**
   sessionQueue の上で呼ぶ。撮り始められたら nil。
   組み合わせられない設定で AVFoundation が例外を投げたときはその理由を返し、promise には触らない
   */
  private func capture(promise: Promise, raw: OSType?, rawSkipped: String?) -> String? {
    // Skia で確実に読めるように JPEG にする。深度は JPEG にも埋め込まれる。
    // RAWと一緒に撮るときは、普通の写真が必ず届くように、JPEG がなければ使える形式を頼む
    let codec: AVVideoCodecType? =
      photoOutput.availablePhotoCodecTypes.contains(.jpeg) ? .jpeg : photoOutput.availablePhotoCodecTypes.first
    let processedFormat: [String: Any]? = codec.map { [AVVideoCodecKey: $0] as [String: Any] }
    var id: Int64?
    do {
      try FukamiObjC.tryBlock {
        let made: AVCapturePhotoSettings
        if let raw {
          // RAW（DNG）と普通の写真を1回で一緒に撮る。普通の写真は深度を取るためだけに使う
          made = AVCapturePhotoSettings(rawPixelFormatType: raw, processedFormat: processedFormat)
        } else if codec == .jpeg, let processedFormat {
          made = AVCapturePhotoSettings(format: processedFormat)
        } else {
          made = AVCapturePhotoSettings()
        }
        made.isDepthDataDeliveryEnabled = self.depthEnabled
        made.embedsDepthDataInPhoto = self.depthEnabled
        if self.depthEnabled {
          // 穴（読めない値）を埋めた深度にする
          made.isDepthDataFiltered = true
        }
        made.photoQualityPrioritization = .balanced
        if self.photoOutput.supportedFlashModes.contains(self.flashMode) {
          made.flashMode = self.flashMode
        }
        id = made.uniqueID
        self.pending[made.uniqueID] = PendingCapture(promise: promise, usedRaw: raw != nil, rawSkipped: rawSkipped)
        self.photoOutput.capturePhoto(with: made, delegate: self)
      }
    } catch {
      if let id {
        pending.removeValue(forKey: id)
      }
      return error.localizedDescription
    }
    return nil
  }

  /** シャッターが切れる瞬間。普通のカメラのように、ファインダーをこの瞬間の絵で止める */
  func photoOutput(_ output: AVCapturePhotoOutput, willCapturePhotoFor resolvedSettings: AVCaptureResolvedPhotoSettings) {
    DispatchQueue.main.async { [weak self] in
      self?.setViewfinderFrozen(true)
    }
  }

  /** ファインダーを止める、または動かし直す。main の上で呼ぶ */
  private func setViewfinderFrozen(_ frozen: Bool) {
    // 映像の表示面は、接続を切ると、最後の絵のまま止まる
    previewLayer.connection?.isEnabled = !frozen
    viewfinder.setFrozen(frozen)
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
    let data = error == nil ? photo.fileDataRepresentation() : nil
    let isRaw = photo.isRawPhoto
    let depthData = error == nil ? photo.depthData : nil
    let hasDepth = depthData != nil
    let id = photo.resolvedSettings.uniqueID
    sessionQueue.async { [weak self] in
      guard let capture = self?.pending[id] else { return }
      if let error {
        capture.failure = error.localizedDescription
        return
      }
      guard let data else {
        capture.failure = "The photo has no data"
        return
      }
      do {
        let url = try FukamiFiles.newFile(isRaw ? "dng" : "jpg")
        try data.write(to: url)
        // 写真に埋め込む深度は8ビットに縮められることがあるので、浮動小数のまま隣に残す。
        // 残せなくても、埋め込まれた深度で続けられる
        if let depthData {
          try? DepthSidecar.write(depthData, for: url)
        }
        if isRaw {
          capture.rawURL = url
        } else {
          capture.processedURL = url
        }
        // 深度がRAWと普通の写真のどちらに付くかは機種で違うかもしれないので、どちらかにあれば深度ありとする
        capture.hasDepth = capture.hasDepth || hasDepth
      } catch {
        capture.failure = error.localizedDescription
      }
    }
  }

  /** RAWと普通の写真の両方が届いた（または失敗した）ところで、撮った結果を返す */
  func photoOutput(
    _ output: AVCapturePhotoOutput,
    didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings,
    error: Error?
  ) {
    let id = resolvedSettings.uniqueID
    sessionQueue.async { [weak self] in
      guard let self, let capture = self.pending.removeValue(forKey: id) else { return }
      defer { self.refreshFrontCamera() }
      if let failure = error?.localizedDescription ?? capture.failure {
        NSLog("[fukami] capture failed (usedRaw=%d): %@", capture.usedRaw, failure)
        capture.removeFiles()
        if capture.usedRaw {
          // 撮り始めた後で、RAWと一緒には撮れないと分かることもある。RAWなしで撮り直す
          self.retryWithoutRaw(promise: capture.promise, rawFailure: failure)
        } else {
          self.unfreezeViewfinder()
          capture.promise.reject(CaptureFailedException(failure))
        }
        return
      }
      guard let processedURL = capture.processedURL else {
        capture.removeFiles()
        self.unfreezeViewfinder()
        capture.promise.reject(CaptureFailedException("The photo has no data"))
        return
      }
      var result: [String: Any] = [
        "uri": processedURL.absoluteString,
        "hasDepth": capture.hasDepth,
        "rawSkipped": capture.rawSkipped != nil,
      ]
      if let reason = capture.rawSkipped {
        result["rawSkippedReason"] = reason
      }
      if let size = Self.uprightSize(processedURL) {
        result["width"] = size.width
        result["height"] = size.height
      }
      if let rawURL = capture.rawURL {
        result["rawUri"] = rawURL.absoluteString
      }
      capture.promise.resolve(result)
    }
  }

  /** 撮れなかったときに、止めたファインダーを動かし直す */
  private func unfreezeViewfinder() {
    DispatchQueue.main.async { [weak self] in
      self?.setViewfinderFrozen(false)
    }
  }

  private func emitError(_ message: String) {
    DispatchQueue.main.async { [weak self] in
      self?.onCameraError(["message": message])
    }
  }

  /**
   main の上で呼ぶ。カメラごとのセンサーの向き（iPhone 17 の前面カメラなど）に合わせて、
   プレビュー・LUT のファインダー・撮影の回転角度を RotationCoordinator に追従させる。
   プレビューの角度は画面の向きに、撮影の角度は端末の持ち方に従うので、画面の向きをロックしていても、横に持てば横の写真になる
   */
  private func setupRotation(for device: AVCaptureDevice) {
    previewRotationObservation?.invalidate()
    previewRotationObservation = nil
    captureRotationObservation?.invalidate()
    captureRotationObservation = nil
    rotationCoordinator = nil
    rotationDevice = device
    if #available(iOS 17.0, *) {
      let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: previewLayer)
      rotationCoordinator = coordinator
      applyAngles(
        preview: coordinator.videoRotationAngleForHorizonLevelPreview,
        capture: coordinator.videoRotationAngleForHorizonLevelCapture)
      previewRotationObservation = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview, options: [.new]) {
        [weak self] _, change in
        guard let angle = change.newValue else { return }
        DispatchQueue.main.async {
          self?.applyAngles(preview: angle)
        }
      }
      captureRotationObservation = coordinator.observe(\.videoRotationAngleForHorizonLevelCapture, options: [.new]) {
        [weak self] _, change in
        guard let angle = change.newValue else { return }
        DispatchQueue.main.async {
          self?.applyAngles(capture: angle)
        }
      }
    } else {
      applyInterfaceOrientation()
    }
  }

  /** 画面の向きは端末の向きより少し遅れて変わるので、回り終えるころに読む */
  @objc private func deviceOrientationChanged() {
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
      self?.applyInterfaceOrientation()
    }
  }

  /** main の上で呼ぶ。iOS 16 では RotationCoordinator がないので、画面の向きから角度を決める */
  private func applyInterfaceOrientation() {
    guard let device = rotationDevice else { return }
    let front = device.position == .front
    let angle: CGFloat
    switch window?.windowScene?.interfaceOrientation {
    case .landscapeRight: angle = front ? 180 : 0
    case .landscapeLeft: angle = front ? 0 : 180
    case .portraitUpsideDown: angle = 270
    default: angle = 90
    }
    guard angle != previewAngle || angle != captureAngle || !frameSent else { return }
    applyAngles(preview: angle, capture: angle)
  }

  /** main の上で呼ぶ。渡した角度を、プレビュー、LUT のファインダー、撮影に当て、映像の形を JS に知らせる */
  private func applyAngles(preview: CGFloat? = nil, capture: CGFloat? = nil) {
    if let preview {
      previewAngle = preview
      if let connection = previewLayer.connection {
        Self.rotate(connection, to: preview)
      }
    }
    if let capture {
      captureAngle = capture
    }
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if let preview {
        self.previewRotationAngle = preview
        if self.viewfinderConnected, let connection = self.viewfinder.output.connection(with: .video) {
          Self.rotate(connection, to: preview)
        }
      }
      if let capture {
        self.captureRotationAngle = capture
        if let connection = self.photoOutput.connection(with: .video) {
          Self.rotate(connection, to: capture)
        }
      }
    }
    emitFrame()
  }

  /** main の上で呼ぶ。ファインダーの映像の比と、画面の向きから見た端末の傾きを知らせる */
  private func emitFrame() {
    guard let device = rotationDevice else { return }
    let size = CMVideoFormatDescriptionGetDimensions(device.activeFormat.formatDescription)
    guard size.width > 0, size.height > 0 else { return }
    let sensorRatio = Double(size.width) / Double(size.height)
    let sideways = Int(previewAngle.rounded()) % 180 != 0
    // 前面のカメラは画面の側を向くので、端末を回したときに角度の増える向きが、背面と逆になる
    let diff = Int((captureAngle - previewAngle).rounded()) * (device.position == .front ? 1 : -1)
    frameSent = true
    // 調べるための記録。折りたたみの機種での、画面と映像の向きの関係を確かめる（docs/capture.md）
    NSLog(
      "[fukami] frame sensor=%dx%d preview=%.0f capture=%.0f window=%.0fx%.0f",
      size.width, size.height, previewAngle, captureAngle, window?.bounds.width ?? 0, window?.bounds.height ?? 0)
    onCameraFrame([
      "ratio": sideways ? 1 / sensorRatio : sensorRatio,
      "tilt": ((diff % 360) + 360) % 360,
    ])
  }

  /** 接続に回転の角度を当てる。受け付けない角度なら何もしない */
  private static func rotate(_ connection: AVCaptureConnection, to angle: CGFloat) {
    if #available(iOS 17.0, *) {
      if connection.isVideoRotationAngleSupported(angle) {
        connection.videoRotationAngle = angle
      }
    } else if connection.isVideoOrientationSupported {
      let front = connection.inputPorts.first?.sourceDevicePosition == .front
      switch angle {
      case 0: connection.videoOrientation = front ? .landscapeLeft : .landscapeRight
      case 180: connection.videoOrientation = front ? .landscapeRight : .landscapeLeft
      case 270: connection.videoOrientation = .portraitUpsideDown
      default: connection.videoOrientation = .portrait
      }
    }
  }

  /** 書き出した写真の、向きを直した大きさ */
  private static func uprightSize(_ url: URL) -> (width: Int, height: Int)? {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = (properties[kCGImagePropertyPixelWidth] as? NSNumber)?.intValue,
      let height = (properties[kCGImagePropertyPixelHeight] as? NSNumber)?.intValue
    else { return nil }
    // EXIF の向き 5〜8 は、縦横が入れ替わる
    let orientation = (properties[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
    return orientation >= 5 ? (height, width) : (width, height)
  }
}
