import AVFoundation
import ExpoModulesCore

/**
 深度つきで撮るカメラの画面。背面のカメラだけを使い、縦向きで撮る。
 撮った写真のJPEGには、深度（取れるカメラなら）が埋め込まれる。取り出すのは PhotoLoader の仕事。
 */
class FukamiDepthCameraView: ExpoView, AVCapturePhotoCaptureDelegate {
  let onCameraReady = EventDispatcher()
  let onCameraError = EventDispatcher()

  private let session = AVCaptureSession()
  private let sessionQueue = DispatchQueue(label: "fukami.depth-camera")
  private let photoOutput = AVCapturePhotoOutput()
  private let previewLayer: AVCaptureVideoPreviewLayer
  // 以下の3つは sessionQueue の上だけで触る
  private var configured = false
  private var depthEnabled = false
  private var pending: [Int64: Promise] = [:]

  required init(appContext: AppContext? = nil) {
    previewLayer = AVCaptureVideoPreviewLayer(session: session)
    super.init(appContext: appContext)
    clipsToBounds = true
    previewLayer.videoGravity = .resizeAspect
    layer.addSublayer(previewLayer)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    previewLayer.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      start()
    } else {
      sessionQueue.async { [session] in
        if session.isRunning {
          session.stopRunning()
        }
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
    sessionQueue.async { [weak self] in
      guard let self else { return }
      if !self.configured {
        guard self.configure() else { return }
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
    // 深度を出せるかは、入力と出力をつないだ後でないとわからない
    depthEnabled = photoOutput.isDepthDataDeliverySupported
    photoOutput.isDepthDataDeliveryEnabled = depthEnabled
    photoOutput.maxPhotoQualityPrioritization = .quality
    session.commitConfiguration()
    configured = true

    let enabled = depthEnabled
    let deviceName = choice.device.localizedName
    DispatchQueue.main.async { [weak self] in
      if let connection = self?.previewLayer.connection {
        Self.setPortrait(connection)
      }
      self?.onCameraReady(["depthSupported": enabled, "device": deviceName])
    }
    return true
  }

  func takePicture(promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self, self.configured, self.session.isRunning else {
        promise.reject(CameraNotReadyException())
        return
      }
      let settings: AVCapturePhotoSettings
      if self.photoOutput.availablePhotoCodecTypes.contains(.jpeg) {
        // Skia で確実に読めるように JPEG にする。深度は JPEG にも埋め込まれる
        settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
      } else {
        settings = AVCapturePhotoSettings()
      }
      settings.isDepthDataDeliveryEnabled = self.depthEnabled
      settings.embedsDepthDataInPhoto = self.depthEnabled
      if self.depthEnabled {
        // 穴（読めない値）を埋めた深度にする
        settings.isDepthDataFiltered = true
      }
      settings.photoQualityPrioritization = .balanced
      if let connection = self.photoOutput.connection(with: .video) {
        Self.setPortrait(connection)
      }
      self.pending[settings.uniqueID] = promise
      self.photoOutput.capturePhoto(with: settings, delegate: self)
    }
  }

  func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
    let data = error == nil ? photo.fileDataRepresentation() : nil
    let hasDepth = photo.depthData != nil
    let id = photo.resolvedSettings.uniqueID
    sessionQueue.async { [weak self] in
      guard let promise = self?.pending.removeValue(forKey: id) else { return }
      if let error {
        promise.reject(CaptureFailedException(error.localizedDescription))
        return
      }
      guard let data else {
        promise.reject(CaptureFailedException("写真のデータがありません"))
        return
      }
      do {
        let url = try FukamiFiles.newFile("jpg")
        try data.write(to: url)
        promise.resolve(["uri": url.absoluteString, "hasDepth": hasDepth])
      } catch {
        promise.reject(CaptureFailedException(error.localizedDescription))
      }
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
