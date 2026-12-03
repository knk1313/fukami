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
}

export interface CapturedPhoto {
  uri: string;
  hasDepth: boolean;
}

export interface CameraReadyEvent {
  /** 深度つきで撮れるか */
  depthSupported: boolean;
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
