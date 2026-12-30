import { NativeModule, requireNativeModule } from "expo";

import type { DepthMap, LoadedPhoto, MonoDepthModelStatus } from "./FukamiDepth.types";

declare class FukamiDepthModule extends NativeModule<Record<string, never>> {
  /** 深度を取れる背面のカメラがあるか（目安）。Android は今は常に false */
  isDepthCaptureSupported(): boolean;
  /** 写真を、向きを直したJPEGと深度の画像（あれば）にして、キャッシュに書き出す */
  loadPhotoAsync(uri: string): Promise<LoadedPhoto>;
  /**
   * RAWを現像した写真と、同時に撮った普通の写真の深度（あれば）にする。iOS だけにある。
   * 現像に失敗したときは、普通の写真を loadPhotoAsync と同じく読んで返す（fromRaw はない）。
   * 普通の写真とRAWのファイルは、終わったら消す
   */
  loadRawPhotoAsync(rawUri: string, processedUri: string): Promise<LoadedPhoto>;
  /**
   * 読み込んだ写真を、幅 ÷ 高さが ratio になるように真ん中から切る。深度も同じ範囲で切る。iOS だけにある。
   * 元のファイルは消す
   */
  cropPhotoAsync(photo: LoadedPhoto, ratio: number): Promise<LoadedPhoto>;
  /** 撮った写真のファイルを、撮影の情報と深度を残したまま、幅 ÷ 高さが ratio になるように真ん中から切った写しを作り、その場所を返す。iOS だけにある */
  cropCaptureAsync(uri: string, ratio: number): Promise<string>;
  /**
   * キャッシュに残った写真と深度のファイルを消す。keep に挙げた uri と、呼んだ後に作ったファイルは残す。iOS だけにある
   */
  clearCachedFilesAsync(keep: string[]): Promise<void>;
  /** 写真から深度を推定するモデルの状態（docs/mono-depth.md） */
  monoDepthModelStatus(): MonoDepthModelStatus;
  /** 推定のモデル（約50MB）を落とし、端末の中でコンパイルする。iOS だけにある。写真は送らない */
  downloadMonoDepthModelAsync(): Promise<void>;
  /** 向きを直した写真（LoadedPhoto の uri）から深度を推定する。iOS だけにあり、モデルが要る */
  estimateDepthAsync(photoUri: string): Promise<DepthMap>;
}

export default requireNativeModule<FukamiDepthModule>("FukamiDepth");
