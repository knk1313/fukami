import type { StyleProp, ViewStyle } from "react-native";

/** 写真から取り出した深度の画像。白いほど近い（8ビットの灰色のPNG） */
export interface DepthMap {
  uri: string;
  width: number;
  height: number;
  /** 写真に入っていたのが視差（disparity）か深度（depth）か。どちらも、近いほど白く直してある */
  source: "disparity" | "depth";
  /** 端末が付けた品質の目安 */
  quality: "high" | "low";
  /** absolute なら実際の距離に比例し、relative なら前後の順だけが正しい */
  accuracy: "absolute" | "relative";
}

/** 向きを直した写真。depth は、深度が入っていた写真だけにある */
export interface LoadedPhoto {
  uri: string;
  width: number;
  height: number;
  depth?: DepthMap;
  /** RAWを現像した写真なら true（docs/raw.md） */
  fromRaw?: boolean;
}

export interface CapturedPhoto {
  /** 普通の写真（JPEG）。RAWで撮ったときは、深度を取るためだけに使う */
  uri: string;
  hasDepth: boolean;
  /** 一緒に撮ったRAW（DNG）。RAWで撮れなかったときはない */
  rawUri?: string;
  /** RAWで撮れるカメラなのに、RAWを受け付けない組み合わせ（深度と一緒など）で、普通の写真だけで撮った */
  rawSkipped: boolean;
  /** rawSkipped のときの、端末が返した理由（実機で確かめるため） */
  rawSkippedReason?: string;
}

/** 撮るRAWの形式。proraw は Apple ProRAW（何枚かを合成したRAW）、bayer はセンサーの値そのままのRAW、none はRAWなし */
export type RawFormat = "proraw" | "bayer" | "none";

export interface CameraReadyEvent {
  /** 深度つきで撮れるか */
  depthSupported: boolean;
  /** RAWで撮れるなら、その形式 */
  rawFormat: RawFormat;
  /** 使っているカメラの名前（端末が付けたもの） */
  device: string;
  /**
   * シャッター音を消せるか。iOS 18 以降で、iOS が許す端末と地域だけ true。
   * 日本や韓国などの、決まりで鳴らす必要がある所では false
   */
  shutterSoundSuppressionSupported: boolean;
}

export interface CameraErrorEvent {
  message: string;
}

export interface DepthCameraViewProps {
  style?: StyleProp<ViewStyle>;
  /** シャッター音を鳴らすか。false でも、消せない端末では鳴る（CameraReadyEvent の shutterSoundSuppressionSupported） */
  shutterSoundEnabled: boolean;
  onCameraReady?: (event: { nativeEvent: CameraReadyEvent }) => void;
  onCameraError?: (event: { nativeEvent: CameraErrorEvent }) => void;
}

export interface DepthCameraViewRef {
  takePictureAsync(): Promise<CapturedPhoto>;
}
