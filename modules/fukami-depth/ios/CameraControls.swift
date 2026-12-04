import AVFoundation
import ExpoModulesCore

/** 手動の露出。ISO とシャッター速度（秒）の組。JS から渡す */
struct ManualExposure: Record {
  @Field var iso: Double = 0
  @Field var duration: Double = 0
}

/**
 撮る前の露出・ホワイトバランス・ピントの指定（docs/capture.md）。nil は端末に任せる。
 FukamiDepthCameraView の sessionQueue の上だけで触る
 */
struct CameraControlState {
  var manualExposure: (iso: Float, duration: Double)?
  /** 露出補正（段）。端末に任せた露出のときだけ効く */
  var exposureBias: Float = 0
  /** ホワイトバランスの色温度（K） */
  var whiteBalance: Float?
  /** ピントの位置。0が一番近く、1が一番遠い */
  var lensPosition: Float?
  /** 長押しで、ピントと露出を固定した。触り直すと外す */
  var locked = false
  /** ピントと露出を合わせる場所（カメラの座標で0〜1）。nil は真ん中 */
  var point: CGPoint?
}

/** AVCaptureDevice に、CameraControlState を当てる。どれも sessionQueue の上で呼ぶ */
enum CameraControls {
  /** 変えられる範囲と、手動にできるか。カメラの形式を決めた後で読む */
  static func ranges(_ device: AVCaptureDevice) -> [String: Any] {
    let format = device.activeFormat
    return [
      "minISO": format.minISO,
      "maxISO": format.maxISO,
      "minDuration": format.minExposureDuration.seconds,
      "maxDuration": format.maxExposureDuration.seconds,
      "minBias": device.minExposureTargetBias,
      "maxBias": device.maxExposureTargetBias,
      "manualExposure": device.isExposureModeSupported(.custom),
      // 仮想のカメラ（LiDARやデュアルカメラ）では、好きなゲインで固定できないことがある
      "manualWhiteBalance": device.isLockingWhiteBalanceWithCustomDeviceGainsSupported,
      "manualFocus": device.isLockingFocusWithCustomLensPositionSupported,
      "pointOfInterest": device.isFocusPointOfInterestSupported || device.isExposurePointOfInterestSupported,
    ]
  }

  /**
   今の値。端末に任せているときも、端末が選んだ値を返す。
   自動か手動かは、頼んだ値ではなく、カメラが今そうなっているかで決める（当てられなかった指定を、手動と見せないため）。
   値は札に出す細かさに丸める。細かい揺れのたびに知らせないため
   */
  static func status(_ device: AVCaptureDevice, _ state: CameraControlState) -> [String: Any] {
    var status: [String: Any] = [
      "iso": device.iso.rounded(),
      "duration": significant(device.exposureDuration.seconds, digits: 4),
      "exposureBias": (device.exposureTargetBias * 10).rounded() / 10,
      // 測った明るさと、狙った明るさの差（段）。手動の露出で、明るすぎ・暗すぎを示すのに使う
      "exposureOffset": (device.exposureTargetOffset * 10).rounded() / 10,
      "lensPosition": (device.lensPosition * 100).rounded() / 100,
      "exposureAuto": device.exposureMode != .custom,
      "whiteBalanceAuto": !(state.whiteBalance != nil && device.whiteBalanceMode == .locked),
      "focusAuto": !(state.lensPosition != nil && device.focusMode == .locked),
      "locked": state.locked,
    ]
    // 色温度に直せない値（範囲の外のゲインなど）では例外になることがあるので、受け止めて省く
    try? FukamiObjC.tryBlock {
      let values = device.temperatureAndTintValues(for: device.deviceWhiteBalanceGains)
      status["whiteBalance"] = (values.temperature / 50).rounded() * 50
    }
    return status
  }

  static func applyAll(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyExposure, applyBias, applyWhiteBalance, applyFocus], state)
  }

  /** 露出（手動か、端末に任せるか、固定か）と、合わせる場所。露出補正は露出の決め方で変わるので、一緒に当て直す */
  static func updateExposure(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyExposure, applyBias], state)
  }

  static func updateBias(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyBias], state)
  }

  static func updateWhiteBalance(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyWhiteBalance], state)
  }

  static func updateFocus(_ device: AVCaptureDevice, _ state: CameraControlState) {
    configure(device, [applyFocus], state)
  }

  /** 触った場所に、ピントと露出を合わせ直す。手動にしたものは、そのまま */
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
    if let manual = state.manualExposure, device.isExposureModeSupported(.custom) {
      let format = device.activeFormat
      let iso = clamp(manual.iso, format.minISO, format.maxISO)
      let seconds = clamp(manual.duration, format.minExposureDuration.seconds, format.maxExposureDuration.seconds)
      device.setExposureModeCustom(
        duration: CMTime(seconds: seconds, preferredTimescale: 1_000_000_000),
        iso: iso,
        completionHandler: nil
      )
      return
    }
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

  private static func applyBias(_ device: AVCaptureDevice, _ state: CameraControlState) {
    // 手動の露出では、露出補正は写りに効かず、測った明るさとの差（exposureTargetOffset）だけをずらす。
    // 差を正しく見せるため、手動の間は0にしておき、自動に戻したら当て直す
    let wanted = state.manualExposure == nil ? state.exposureBias : 0
    let bias = clamp(wanted, device.minExposureTargetBias, device.maxExposureTargetBias)
    device.setExposureTargetBias(bias, completionHandler: nil)
  }

  private static func applyWhiteBalance(_ device: AVCaptureDevice, _ state: CameraControlState) {
    if let kelvin = state.whiteBalance, device.isLockingWhiteBalanceWithCustomDeviceGainsSupported {
      var gains = device.deviceWhiteBalanceGains(
        for: AVCaptureDevice.WhiteBalanceTemperatureAndTintValues(temperature: kelvin, tint: 0)
      )
      // ゲインは1から端末の上限までしか受け付けない
      let maxGain = device.maxWhiteBalanceGain
      gains.redGain = clamp(gains.redGain, 1, maxGain)
      gains.greenGain = clamp(gains.greenGain, 1, maxGain)
      gains.blueGain = clamp(gains.blueGain, 1, maxGain)
      device.setWhiteBalanceModeLocked(with: gains, completionHandler: nil)
      return
    }
    if device.isWhiteBalanceModeSupported(.continuousAutoWhiteBalance) {
      device.whiteBalanceMode = .continuousAutoWhiteBalance
    }
  }

  private static func applyFocus(_ device: AVCaptureDevice, _ state: CameraControlState) {
    if let lens = state.lensPosition, device.isLockingFocusWithCustomLensPositionSupported {
      device.setFocusModeLocked(lensPosition: clamp(lens, 0, 1), completionHandler: nil)
      return
    }
    if device.isFocusPointOfInterestSupported {
      device.focusPointOfInterest = state.point ?? CGPoint(x: 0.5, y: 0.5)
    }
    // autoFocus は、1回合わせたら固定になる
    let mode: AVCaptureDevice.FocusMode = state.locked ? .autoFocus : .continuousAutoFocus
    if device.isFocusModeSupported(mode) {
      device.focusMode = mode
    }
  }

  /** 有効数字 digits 桁に丸める */
  private static func significant(_ value: Double, digits: Int) -> Double {
    guard value > 0, value.isFinite else { return value }
    let scale = pow(10, Double(digits) - log10(value).rounded(.up))
    return (value * scale).rounded() / scale
  }

  private static func clamp<T: Comparable>(_ value: T, _ low: T, _ high: T) -> T {
    return min(max(value, low), high)
  }
}
