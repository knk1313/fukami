import AVFoundation

/** 深度を取るのに使うカメラを選ぶ（背面と前面） */
enum DepthCameraDevices {
  struct Choice {
    let device: AVCaptureDevice
    let supportsDepth: Bool
  }

  /** 好ましい順。LiDAR、広角＋超広角、広角＋望遠、3眼。どれもなければ、深度なしの広角 */
  static let preferredTypes: [AVCaptureDevice.DeviceType] = [
    .builtInLiDARDepthCamera,
    .builtInDualWideCamera,
    .builtInDualCamera,
    .builtInTripleCamera,
  ]

  static func bestBackCamera() -> Choice? {
    let session = AVCaptureDevice.DiscoverySession(
      deviceTypes: preferredTypes + [.builtInWideAngleCamera],
      mediaType: .video,
      position: .back
    )
    for type in preferredTypes {
      if let device = session.devices.first(where: { $0.deviceType == type }), hasDepthFormat(device) {
        return Choice(device: device, supportsDepth: true)
      }
    }
    if let wide = session.devices.first(where: { $0.deviceType == .builtInWideAngleCamera }) {
      return Choice(device: wide, supportsDepth: false)
    }
    return nil
  }

  /**
   前面のカメラ。深度の取れる TrueDepth を先に、なければ深度なしの広角。
   折りたたみの機種には、内側の画面用と外側の画面用の2台があり、使っている画面の側を選ぶ
   */
  static func bestFrontCamera(unfolded: Bool) -> Choice? {
    if #available(iOS 27.1, *) {
      let type: AVCaptureDevice.DeviceType = unfolded ? .builtInInnerUltraWideCamera : .builtInOuterUltraWideCamera
      let folding = AVCaptureDevice.DiscoverySession(deviceTypes: [type], mediaType: .video, position: .front)
      if let device = folding.devices.first {
        return Choice(device: device, supportsDepth: hasDepthFormat(device))
      }
    }
    let session = AVCaptureDevice.DiscoverySession(
      deviceTypes: [.builtInTrueDepthCamera, .builtInWideAngleCamera],
      mediaType: .video,
      position: .front
    )
    if let trueDepth = session.devices.first(where: { $0.deviceType == .builtInTrueDepthCamera }), hasDepthFormat(trueDepth) {
      return Choice(device: trueDepth, supportsDepth: true)
    }
    if let wide = session.devices.first(where: { $0.deviceType == .builtInWideAngleCamera }) {
      return Choice(device: wide, supportsDepth: false)
    }
    return nil
  }

  private static func hasDepthFormat(_ device: AVCaptureDevice) -> Bool {
    return device.formats.contains { !$0.supportedDepthDataFormats.isEmpty }
  }
}
