import AVFoundation
import ExpoModulesCore

/**
 深度つきで撮るカメラの画面。背面のカメラだけを使い、縦向きで撮る。
 撮った写真のJPEGには、深度（取れるカメラなら）が埋め込まれる。埋め込みは8ビットに縮められることがあるので、
 浮動小数の深度を写真の隣にも残す（DepthSidecar）。取り出すのは PhotoLoader の仕事。
 RAWで撮れるカメラでは、RAW（DNG）と普通の写真（JPEG）を1回で一緒に撮る。写真の元はRAWにし、普通の写真は深度を取るためだけに使う（docs/raw.md）
 */
class FukamiDepthCameraView: ExpoView, AVCapturePhotoCaptureDelegate {
  let onCameraReady = EventDispatcher()
  let onCameraError = EventDispatcher()
  /** 露出・ホワイトバランス・ピントの今の値。変わったときだけ、間を空けて知らせる */
  let onCameraStatus = EventDispatcher()
  /** ファインダーの明るさの分布と、白とびの割合。数えている間、間を空けて知らせる */
  let onHistogram = EventDispatcher()

  private let session = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "fukami.depth-camera")
  private let photoOutput = AVCapturePhotoOutput()
  private let previewLayer: AVCaptureVideoPreviewLayer
  /** 写り（LUT）とゼブラを重ねたファインダー。当てるときだけ、previewLayer の上に重ねて描く（ViewfinderRenderer.swift） */
  private let viewfinder = ViewfinderRenderer()
  // 以下は sessionQueue の上だけで触る
  private var configured = false
  private var depthEnabled = false
  private var raw: RawChoice?
  /** RAWで撮れなかったときの、AVFoundation の理由。以後は深度を優先して、普通の写真だけで撮る */
  private var rawFailure: String?
  private var pending: [Int64: PendingCapture] = [:]
  /** 使っているカメラ。設定が終わるまでは nil */
  private var device: AVCaptureDevice?
  /** 撮る前の露出・ホワイトバランス・ピントの指定（CameraControls.swift） */
  private var controls = CameraControlState()
  private var statusTimer: DispatchSourceTimer?
  private var lastStatus: [String: Any]?
  /** ファインダーに写りを当てるための映像を、セッションにつなげたか */
  private var viewfinderConnected = false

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
    viewfinder.setHistogramHandler { [weak self] bins, clipped in
      self?.onHistogram(["bins": bins, "clipped": clipped])
    }
  }

  deinit {
    statusTimer?.cancel()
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
      // 画面に出ていない間は、今の値を読まない
      self.statusTimer?.cancel()
      self.statusTimer = nil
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
          self?.emitError("カメラの使用が許可されていません。設定のアプリから許可してください")
        }
      }
    default:
      emitError("カメラの使用が許可されていません。設定のアプリから許可してください")
    }
  }

  private func startSession() {
    // 前に撮って止めたままのファインダーを、動かし直す
    unfreezeViewfinder()
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if !self.configured {
        guard self.configure() else { return }
      } else if let device = self.device {
        // 画面に戻ってきたとき。止めている間に、ほかのアプリがカメラの設定を変えていることがあるので、当て直す
        CameraControls.applyAll(device, self.controls)
        self.lastStatus = nil
        self.startStatusTimer()
      }
      if !self.session.isRunning {
        self.session.startRunning()
      }
    }
  }

  /** sessionQueue の上で呼ぶ */
  private func configure() -> Bool {
    guard let choice = DepthCameraDevices.bestBackCamera() else {
      emitError("背面のカメラが見つかりません")
      return false
    }
    session.beginConfiguration()
    session.sessionPreset = .photo
    do {
      let input = try AVCaptureDeviceInput(device: choice.device)
      guard session.canAddInput(input), session.canAddOutput(photoOutput) else {
        session.commitConfiguration()
        emitError("カメラを使う準備ができませんでした")
        return false
      }
      session.addInput(input)
      session.addOutput(photoOutput)
    } catch {
      session.commitConfiguration()
      emitError("カメラを開けませんでした: \(error.localizedDescription)")
      return false
    }
    // 深度とRAWを出せるかは、入力と出力をつないだ後でないとわからない
    configureDepthAndRaw()
    connectViewfinder()
    if depthEnabled {
      selectLargestDepthFormat(choice.device)
    }
    photoOutput.maxPhotoQualityPrioritization = .quality
    session.commitConfiguration()
    configured = true
    device = choice.device
    // 設定が終わる前に JS から届いた指定を、ここでまとめて当てる
    CameraControls.applyAll(choice.device, controls)
    let controlRanges = CameraControls.ranges(choice.device)
    startStatusTimer()

    let enabled = depthEnabled
    let rawKind = raw?.kind ?? "none"
    let deviceName = choice.device.localizedName
    let depthFormat = depthEnabled ? Self.describe(choice.device.activeDepthDataFormat) : nil
    let viewfinderSupported = viewfinderConnected
    DispatchQueue.main.async { [weak self] in
      if let connection = self?.previewLayer.connection {
        Self.setPortrait(connection)
      }
      var event: [String: Any] = [
        "depthSupported": enabled,
        "rawFormat": rawKind,
        "device": deviceName,
        "controls": controlRanges,
        "viewfinderLutSupported": viewfinderSupported,
      ]
      if let depthFormat {
        event["depthFormat"] = depthFormat
      }
      self?.onCameraReady(event)
    }
    return true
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
      Self.setPortrait(connection)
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

  /** 白とびしそうな所に、斜めの縞（ゼブラ）を重ねるか */
  func setZebraEnabled(_ enabled: Bool) {
    viewfinder.setZebra(enabled)
    updateViewfinderFrames()
  }

  /** ヒストグラムを数えて、onHistogram で知らせるか */
  func setHistogramEnabled(_ enabled: Bool) {
    viewfinder.setHistogram(enabled)
    updateViewfinderFrames()
  }

  /** 写りもゼブラもヒストグラムも使わないときは、映像を止めて電池を使わない */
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

  /** 手動の露出（ISO とシャッター速度）。nil なら端末に任せる */
  func setManualExposure(_ value: ManualExposure?) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.controls.manualExposure = value.map { (iso: Float($0.iso), duration: $0.duration) }
      if let device = self.device {
        CameraControls.updateExposure(device, self.controls)
      }
    }
  }

  func setExposureBias(_ value: Double) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.controls.exposureBias = Float(value)
      if let device = self.device {
        CameraControls.updateBias(device, self.controls)
      }
    }
  }

  /** ホワイトバランスの色温度（K）。nil なら端末に任せる */
  func setWhiteBalance(_ value: Double?) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.controls.whiteBalance = value.map { Float($0) }
      if let device = self.device {
        CameraControls.updateWhiteBalance(device, self.controls)
      }
    }
  }

  /** ピントの位置（0が一番近く、1が一番遠い）。nil なら端末に任せる */
  func setLensPosition(_ value: Double?) {
    sessionQueue.async { [weak self] in
      guard let self else { return }
      self.controls.lensPosition = value.map { Float($0) }
      if let device = self.device {
        CameraControls.updateFocus(device, self.controls)
      }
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
        self.emitStatus(force: true)
      }
    }
  }

  /** sessionQueue の上で呼ぶ。今の値を、4分の1秒ごとに読んで知らせる */
  private func startStatusTimer() {
    statusTimer?.cancel()
    let timer = DispatchSource.makeTimerSource(queue: sessionQueue)
    timer.schedule(deadline: .now(), repeating: .milliseconds(250))
    timer.setEventHandler { [weak self] in
      self?.emitStatus(force: false)
    }
    timer.resume()
    statusTimer = timer
  }

  /** sessionQueue の上で呼ぶ。前に知らせた値と同じなら知らせない（force のときは知らせる） */
  private func emitStatus(force: Bool) {
    guard let device, session.isRunning else { return }
    let status = CameraControls.status(device, controls)
    if !force, let lastStatus, NSDictionary(dictionary: lastStatus).isEqual(to: status) {
      return
    }
    lastStatus = status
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
        Self.setPortrait(connection)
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
        capture.failure = "写真のデータがありません"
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
        capture.promise.reject(CaptureFailedException("写真のデータがありません"))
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

  private static func setPortrait(_ connection: AVCaptureConnection) {
    if #available(iOS 17.0, *) {
      if connection.isVideoRotationAngleSupported(90) {
        connection.videoRotationAngle = 90
      }
    } else if connection.isVideoOrientationSupported {
      connection.videoOrientation = .portrait
    }
  }
}
