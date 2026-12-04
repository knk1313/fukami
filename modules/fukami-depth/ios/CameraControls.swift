import AVFoundation
import ExpoModulesCore

/**
 触って合わせるピントと露出の指定（docs/capture.md）。
 FukamiDepthCameraView の sessionQueue の上だけで触る
 */
struct CameraControlState {
  /** 長押しで、ピントと露出を固定した。触り直すと外す */
  var locked = false
  /** ピントと露出を合わせる場所（カメラの座標で0〜1）。nil は真ん中 */
  var point: CGPoint?
}

/** AVCaptureDevice に、CameraControlState を当てる。どれも sessionQueue の上で呼ぶ */
enum CameraControls {
  /** 触った場所にピントや露出を合わせられるか。カメラの形式を決めた後で読む */
  static func pointOfInterestSupported(_ device: AVCaptureDevice) -> Bool {
    return device.isFocusPointOfInterestSupported || device.isExposurePointOfInterestSupported
  }

  /** 今の状態。長押しで固定しているかだけを知らせる */
  static func status(_ state: CameraControlState) -> [String: Any] {
    return ["locked": state.locked]
  }

  /** カメラを立ち上げたとき。露出補正とホワイトバランスは端末に任せ、ピントと露出を今の指定で合わせる */
  static func applyAll(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyExposure, resetBias, autoWhiteBalance, applyFocus], state)
  }

  /** 触った場所に、ピントと露出を合わせ直す */
  static func updatePoint(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyExposure, applyFocus], state)
  }

  /**
   設定を変えるあいだ、カメラを押さえて、steps を順に当てる。
   組み合わせられない値で AVFoundation が例外を投げても、アプリを止めずに、その1つだけを今の設定のまま残し、残りは当てる
   */
  private static func configure(
    _ device: AVCaptureDevice,
    _ steps: [(AVCaptureDevice, CameraControlState) -> Void],
    _ state: CameraControlState
  ) {
    do {
      try device.lockForConfiguration()
    } catch {
      return
    }
    defer { device.unlockForConfiguration() }
    for step in steps {
      try? FukamiObjC.tryBlock { step(device, state) }
    }
  }

  private static func applyExposure(_ device: AVCaptureDevice, _ state: CameraControlState) {
    // 合わせる場所は、モードを設定し直したときに効く
    if device.isExposurePointOfInterestSupported {
      device.exposurePointOfInterest = state.point ?? CGPoint(x: 0.5, y: 0.5)
    }
    // autoExpose は、1回合わせたら固定になる
    let mode: AVCaptureDevice.ExposureMode = state.locked ? .autoExpose : .continuousAutoExposure
    if device.isExposureModeSupported(mode) {
      device.exposureMode = mode
    }
  }

  private static func resetBias(_ device: AVCaptureDevice, _ state: CameraControlState) {
    device.setExposureTargetBias(0, completionHandler: nil)
  }

  private static func autoWhiteBalance(_ device: AVCaptureDevice, _ state: CameraControlState) {
    if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
      device.whiteBalanceMode = .continuousAutoWhiteBalance
    }
  }

  private static func applyFocus(_ device: AVCaptureDevice, _ state: CameraControlState) {
    if device.isFocusPointOfInterestSupported {
      device.focusPointOfInterest = state.point ?? CGPoint(x: 0.5, y: 0.5)
    }
    // autoFocus は、1回合わせたら固定になる
    let mode: AVCaptureDevice.FocusMode = state.locked ? .autoFocus : .continuousAutoFocus
    if device.isFocusModeSupported(mode) {
      device.focusMode = mode
    }
  }
}
