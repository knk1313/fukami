import { NativeModule, requireNativeModule } from "expo";

import type { LoadedPhoto } from "./FukamiDepth.types";

declare class FukamiDepthModule extends NativeModule<Record<string, never>> {
  /** 深度を取れる背面のカメラがあるか（目安）。Android は今は常に false */
  isDepthCaptureSupported(): boolean;
  /** 写真を、向きを直したJPEGと深度の画像（あれば）にして、キャッシュに書き出す */
  loadPhotoAsync(uri: string): Promise<LoadedPhoto>;
  /**
   * RAWを現像した写真と、同時に撮った普通の写真の深度（あれば）にする。iOS だけにある。
   * 普通の写真とRAWのファイルは、終わったら消す
   */
  loadRawPhotoAsync(rawUri: string, processedUri: string): Promise<LoadedPhoto>;
}

export default requireNativeModule<FukamiDepthModule>("FukamiDepth");
