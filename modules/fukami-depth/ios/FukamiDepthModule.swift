import AVFoundation
import ExpoModulesCore

public class FukamiDepthModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FukamiDepth")

    // 深度を取れる背面のカメラがあるか。目安で、撮れるかの最終の答えは onCameraReady の depthSupported
    Function("isDepthCaptureSupported") { () -> Bool in
      return DepthCameraDevices.bestBackCamera()?.supportsDepth ?? false
    }

    // 写真を、向きを直したJPEGと、深度の画像（あれば）にする
    AsyncFunction("loadPhotoAsync") { (uri: URL) -> [String: Any] in
      return try PhotoLoader.load(url: uri, into: try FukamiFiles.directory())
    }

    // RAWを現像した写真と、同時に撮った普通の写真の深度（あれば）にする。普通の写真とRAWは、終わったら消す
    AsyncFunction("loadRawPhotoAsync") { (rawUri: URL, processedUri: URL) -> [String: Any] in
      return try PhotoLoader.loadRaw(rawURL: rawUri, processedURL: processedUri, into: try FukamiFiles.directory())
    }

    // 読み込んだ写真（loadPhotoAsync などが返したもの）を、縦横比 ratio（幅 ÷ 高さ）に真ん中から切る。深度も同じ範囲で切る
    AsyncFunction("cropPhotoAsync") { (photo: [String: Any], ratio: Double) -> [String: Any] in
      return try PhotoCropper.crop(photo, ratio: ratio, into: try FukamiFiles.directory())
    }

    // 撮った写真のファイルを、撮影の情報と深度を残したまま切った写しを作る。写真のライブラリに残すのに使う
    AsyncFunction("cropCaptureAsync") { (uri: URL, ratio: Double) -> String in
      let output = try FukamiFiles.newFile("jpg")
      try CaptureCropper.crop(uri, ratio: ratio, to: output)
      return output.absoluteString
    }

    // キャッシュに残った写真と深度のファイルを消す。keep（今開いている写真の uri）と、呼んだ後に書いたファイルは残す
    AsyncFunction("clearCachedFilesAsync") { (keep: [String]) in
      try FukamiFiles.removeStale(keeping: keep.compactMap { URL(string: $0) }, before: Date())
    }

    // 写真から深度を推定するモデル（docs/mono-depth.md）。ready は落としてある、missing はまだ落としていない
    Function("monoDepthModelStatus") { () -> String in
      return MonoDepthModel.isReady() ? "ready" : "missing"
    }

    // 推定のモデル（約50MB）を一度だけ落とし、端末の中でコンパイルする。落とすのはモデルだけで、写真は送らない
    AsyncFunction("downloadMonoDepthModelAsync") { () async throws in
      try await MonoDepthModel.download()
    }

    // 向きを直した写真（loadPhotoAsync が返した uri）から深度を推定し、LoadedPhoto.depth と同じ形で返す
    AsyncFunction("estimateDepthAsync") { (photoUri: URL) -> [String: Any] in
      return try MonoDepthEstimator.estimate(photoURL: photoUri, into: try FukamiFiles.directory())
    }

    View(FukamiDepthCameraView.self) {
      Events("onCameraReady", "onCameraError", "onCameraStatus", "onCameraFrame")

      // false の間は、カメラを止める（ビューは残す）。撮る画面が、仕上げる画面の裏に隠れている間に使う
      Prop("active") { (view: FukamiDepthCameraView, value: Bool?) in
        view.setActive(value ?? true)
      }

      // ファインダーに当てる写り（docs/capture.md）。null なら当てない
      Prop("viewfinderLut") { (view: FukamiDepthCameraView, value: ViewfinderLut?) in
        view.setViewfinderLut(value)
      }

      // 使うカメラの向き（"back" か "front"）。変わると、カメラをつなぎ直し、onCameraReady をもう一度送る。
      // Yoga のレイアウトの prop（position）と名前が重なると StyleSheet.absoluteFill が壊れて 0×0 になるため、facing にする
      Prop("facing") { (view: FukamiDepthCameraView, value: String?) in
        view.setPosition(value ?? "back")
      }

      // 表示の倍率（1× が広角、0.5× が超広角）。選べる倍率は onCameraReady の zoomOptions
      Prop("zoom") { (view: FukamiDepthCameraView, value: Double?) in
        view.setZoom(value ?? 1)
      }

      // 撮るときのフラッシュ（"off"、"auto"、"on"）。選べるものは onCameraReady の flashModes
      Prop("flash") { (view: FukamiDepthCameraView, value: String?) in
        view.setFlash(value ?? "off")
      }

      // 触った場所にピントと露出を合わせる。lock なら合わせた後で固定する
      AsyncFunction("focusAtAsync") { (view: FukamiDepthCameraView, x: Double, y: Double, lock: Bool) in
        view.focus(atX: x, y: y, lock: lock)
      }

      AsyncFunction("takePictureAsync") { (view: FukamiDepthCameraView, promise: Promise) in
        view.takePicture(promise: promise)
      }
    }

    // 折りたたみの iPhone の折り目を知らせる。JS が名前なしで呼ぶのは最初の View なので、カメラの後に置く
    View(FukamiFoldView.self) {
      Events("onFoldChange")
    }
  }
}

/** 書き出すファイルの置き場所（端末のキャッシュ。アプリの外には出さない） */
enum FukamiFiles {
  static func directory() throws -> URL {
    let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
    let dir = base.appendingPathComponent("fukami", isDirectory: true)
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    return dir
  }

  static func newFile(_ ext: String, suffix: String = "") throws -> URL {
    return try directory().appendingPathComponent("\(UUID().uuidString)\(suffix).\(ext)")
  }

  /** url がアプリのキャッシュ（directory）の中のファイルか */
  static func isOwned(_ url: URL, directory: URL) -> Bool {
    let base = directory.standardizedFileURL.resolvingSymlinksInPath().path + "/"
    let target = url.standardizedFileURL.resolvingSymlinksInPath().path
    return url.isFileURL && target.hasPrefix(base)
  }

  /** アプリのキャッシュ（directory）の中のファイルだけを消す。写真のライブラリなど、外のファイルには触らない */
  static func removeIfOwned(_ url: URL, directory: URL) {
    guard isOwned(url, directory: directory) else { return }
    try? FileManager.default.removeItem(at: url)
  }

  /**
   キャッシュ（directory）のファイルのうち、keep に挙げたもの以外で、cutoff より前に作って書いたものを消す。
   cutoff より後に作ったか書いたファイル（片付けの最中に撮った写真や、推定した深度）は、使っている途中かもしれないので残す。
   写したファイルは書いた日時を元から引き継ぐので、作った日時も見る
   */
  static func removeStale(keeping keep: [URL], before cutoff: Date) throws {
    let dir = try directory()
    let path = { (url: URL) in url.standardizedFileURL.resolvingSymlinksInPath().path }
    let kept = Set(keep.filter(\.isFileURL).map(path))
    let keys: Set<URLResourceKey> = [.isRegularFileKey, .creationDateKey, .contentModificationDateKey]
    let files = try FileManager.default.contentsOfDirectory(
      at: dir, includingPropertiesForKeys: Array(keys), options: [.skipsHiddenFiles])
    for url in files {
      guard let values = try? url.resourceValues(forKeys: keys), values.isRegularFile == true else { continue }
      let created = values.creationDate ?? .distantPast
      let modified = values.contentModificationDate ?? .distantPast
      guard max(created, modified) < cutoff, !kept.contains(path(url)) else { continue }
      try? FileManager.default.removeItem(at: url)
    }
  }
}

final class PhotoLoadException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "Couldn’t read the photo: \(param)"
  }
}

final class CameraNotReadyException: Exception, @unchecked Sendable {
  override var reason: String {
    "The camera isn’t ready yet"
  }
}

final class CaptureFailedException: GenericException<String>, @unchecked Sendable {
  override var reason: String {
    "Couldn’t take the photo: \(param)"
  }
}
