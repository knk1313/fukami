import type { StyleProp, ViewStyle } from "react-native";

/**
 * 写真から取り出した深度。写真と同じ向き・同じ縦横比で、写真の輪郭に沿って拡大してある（docs/depth.md）。
 * 長い辺は、写真の長い辺と2048の小さいほう
 */
export interface DepthMap {
  /** 8ビットの灰色のPNG。白いほど近い。値は clamp((視差 - min) / (max - min), 0, 1) */
  uri: string;
  /**
   * 浮動小数の視差。width×height 個の Float32（リトルエンディアン、行優先、左上から、ヘッダーなし）。
   * 近いほど大きい。accuracy が absolute なら単位は 1/m。NaN は入らない
   */
  floatUri: string;
  width: number;
  height: number;
  /** 視差の1パーセンタイル。PNG の黒に当たる */
  min: number;
  /** 視差の99パーセンタイル。PNG の白に当たる */
  max: number;
  /** 端末が出したのが視差（disparity）か深度（depth）か。どちらも、視差に直してある */
  source: "disparity" | "depth";
  /** 端末が付けた品質の目安 */
  quality: "high" | "low";
  /** absolute なら実際の距離に比例し、relative なら前後の順だけが正しい */
  accuracy: "absolute" | "relative";
  /**
   * 元にした深度。float は撮ったときに浮動小数のまま残したもの、embedded は写真に埋め込まれたもの（8ビットに縮められていることがある）、
   * estimated は写真から推定したもの（docs/mono-depth.md。accuracy はいつも relative）
   */
  stored: "float" | "embedded" | "estimated";
  /** 拡大する前の深度の大きさ（端末の向きのまま） */
  sourceWidth: number;
  sourceHeight: number;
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

/** 写真から深度を推定するモデルの状態。ready は落としてある、missing はまだ、unsupported はこの端末では推定できない */
export type MonoDepthModelStatus = "ready" | "missing" | "unsupported";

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
  /** 撮る深度の形式と大きさ（例：DepthFloat16 768×576）。深度なしのときはない */
  depthFormat?: string;
  /**
   * シャッター音を消せるか。iOS 18 以降で、iOS が許す端末と地域だけ true。
   * 日本や韓国などの、決まりで鳴らす必要がある所では false
   */
  shutterSoundSuppressionSupported: boolean;
  /** 撮る前に変えられる範囲（docs/capture.md） */
  controls: CameraControlRanges;
  /**
   * ファインダーに写りを当てられるか。ゼブラとヒストグラムも、これが true のときだけ使える。
   * 映像の出力をつなぐと深度やRAWで撮れなくなる機種などでは false
   */
  viewfinderLutSupported: boolean;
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
  /** 手動の露出。null なら端末に任せる */
  manualExposure?: ManualExposure | null;
  /** 露出補正（段）。端末に任せた露出のときだけ効く */
  exposureBias?: number;
  /** ホワイトバランスの色温度（K）。null なら端末に任せる */
  whiteBalance?: number | null;
  /** ピントの位置。0が一番近く、1が一番遠い。null なら端末に任せる */
  lensPosition?: number | null;
  /** ファインダーに当てる写り（LUT）。null なら当てない（docs/capture.md） */
  viewfinderLut?: ViewfinderLut | null;
  /** 白とびしそうな所に、斜めの縞（ゼブラ）を重ねるか（docs/capture.md） */
  zebraEnabled?: boolean;
  /** ヒストグラムを数えて、onHistogram で知らせるか */
  histogramEnabled?: boolean;
  /** ファインダーの明るさの分布。histogramEnabled の間、5分の1秒ごとに届く */
  onHistogram?: (event: { nativeEvent: HistogramEvent }) => void;
  /** 露出・ホワイトバランス・ピントの今の値。4分の1秒ごとに読み、札に出す細かさで変わったときと、触って合わせたときに届く */
  onCameraStatus?: (event: { nativeEvent: CameraStatusEvent }) => void;
}

export interface DepthCameraViewRef {
  takePictureAsync(): Promise<CapturedPhoto>;
  /**
   * 画面の (x, y)（カメラの画面の左上からの点）に、ピントと露出を合わせる。
   * lock なら、合わせた後で固定する。lock でなければ、前の固定を外す
   */
  focusAtAsync(x: number, y: number, lock: boolean): Promise<void>;
}

/** 手動の露出。ISO とシャッター速度（秒）の組 */
export interface ManualExposure {
  iso: number;
  duration: number;
}

/** 撮る前に変えられる範囲と、手動にできるか。使っているカメラの形式で決まる */
export interface CameraControlRanges {
  minISO: number;
  maxISO: number;
  /** シャッター速度（秒） */
  minDuration: number;
  maxDuration: number;
  /** 露出補正（段） */
  minBias: number;
  maxBias: number;
  manualExposure: boolean;
  manualWhiteBalance: boolean;
  manualFocus: boolean;
  /** 触った場所にピントや露出を合わせられるか */
  pointOfInterest: boolean;
}

/** 露出・ホワイトバランス・ピントの今の値。端末に任せているときは、端末が選んだ値 */
export interface CameraStatusEvent {
  iso: number;
  /** シャッター速度（秒） */
  duration: number;
  exposureBias: number;
  /** 測った明るさと、狙った明るさの差（段）。手動の露出で、明るすぎると正、暗すぎると負 */
  exposureOffset: number;
  /** 色温度（K）。読めなかったときはない */
  whiteBalance?: number;
  lensPosition: number;
  /** 自動か。頼んだ値ではなく、カメラが今そうなっているかで決まる */
  exposureAuto: boolean;
  whiteBalanceAuto: boolean;
  focusAuto: boolean;
  /** 長押しで、ピントと露出を固定しているか */
  locked: boolean;
}

/**
 * ファインダーに当てる写り。size×size×size 個の RGB を0〜1で並べる。
 * 並びは .cube と同じで、r が一番速く変わる（src/lut の Lut3D.data と同じ）
 */
export interface ViewfinderLut {
  size: number;
  data: number[];
}

/** ファインダーの明るさの分布。写りを当てる前の映像で数える */
export interface HistogramEvent {
  /** 暗い方から明るい方へ、64段に分けた画素の割合（合わせて1） */
  bins: number[];
  /** 白とびしている（8ビットで250以上の）画素の割合（0〜1） */
  clipped: number;
}
