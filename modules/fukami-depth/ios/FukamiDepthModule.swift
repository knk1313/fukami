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
      Events("onCameraReady", "onCameraError")

      // false なら、iOS が許す端末でシャッター音を消す
      Prop("shutterSoundEnabled") { (view: FukamiDepthCameraView, enabled: Bool) in
        view.setShutterSoundEnabled(enabled)
      }

      AsyncFunction("takePictureAsync") { (view: FukamiDepthCameraView, promise: Promise) in
        view.takePicture(promise: promise)
      }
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
}

final class PhotoLoadException: GenericException<String> {
  override var reason: String {
    "写真を読めませんでした: \(param)"
  }
}

final class CameraNotReadyException: Exception {
  override var reason: String {
    "カメラの準備ができていません"
  }
}

final class CaptureFailedException: GenericException<String> {
  override var reason: String {
    "撮影に失敗しました: \(param)"
  }
}
