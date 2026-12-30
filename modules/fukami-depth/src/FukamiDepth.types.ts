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

/** RAWの現像で、白より明るい光を白へ収めたときの値（光の量）。knee より上を、headroom が1になるように収めてある */
export interface HighlightRange {
  knee: number;
  headroom: number;
}

/** 向きを直した写真。depth は、深度が入っていた写真だけにある */
export interface LoadedPhoto {
  uri: string;
  width: number;
  height: number;
  depth?: DepthMap;
  /** RAWを現像した写真なら true（docs/raw.md） */
  fromRaw?: boolean;
  /** RAWの現像で、白より明るい光を白へ収めた写真だけにある */
  highlight?: HighlightRange;
}

/** 写真から深度を推定するモデルの状態。ready は落としてある、missing はまだ、unsupported はこの端末では推定できない */
export type MonoDepthModelStatus = "ready" | "missing" | "unsupported";

export interface CapturedPhoto {
  /** 普通の写真（JPEG）。RAWで撮ったときは、深度を取るためだけに使う */
  uri: string;
  hasDepth: boolean;
  /** 一緒に撮ったRAW（DNG）。RAWで撮れなかったときはない */
  rawUri?: string;
  /** 普通の写真の、向きを直した大きさ。読めなかったときはない */
  width?: number;
  height?: number;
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
  /** 触った場所にピントや露出を合わせられるか */
  pointOfInterest: boolean;
  /**
   * ファインダーに写りを当てられるか。
   * 映像の出力をつなぐと深度やRAWで撮れなくなる機種などでは false
   */
  viewfinderLutSupported: boolean;
  /** 使っているカメラの向き */
  facing: CameraPosition;
  /** 選べる表示の倍率（1、2、0.5 のうち、このカメラと今の設定で受け付けるもの）。1 が広角 */
  zoomOptions: number[];
  /** 選べるフラッシュ。光らないカメラでは ["off"] だけか、空 */
  flashModes: FlashMode[];
}

/** ファインダーに出ている映像の形。カメラを開いたときと、端末の向きが変わったときに届く */
export interface CameraFrameEvent {
  /** 画面で見える向きの、幅 ÷ 高さ */
  ratio: number;
  /**
   * 画面の向きから見て、端末が傾いている分（右回りの度。0、90、180、270）。
   * 画面が端末と一緒に回れば0。画面の向きをロックしているときに、アイコンだけを回すのに使う
   */
  tilt: number;
}

/** カメラの向き */
export type CameraPosition = "back" | "front";

/** 撮るときのフラッシュ */
export type FlashMode = "off" | "auto" | "on";

export interface CameraErrorEvent {
  message: string;
}

export interface DepthCameraViewProps {
  style?: StyleProp<ViewStyle>;
  onCameraReady?: (event: { nativeEvent: CameraReadyEvent }) => void;
  onCameraFrame?: (event: { nativeEvent: CameraFrameEvent }) => void;
  onCameraError?: (event: { nativeEvent: CameraErrorEvent }) => void;
  /**
   * false の間は、カメラを止める（画面の部品は残す）。省くと true。
   * 撮る画面を、仕上げる画面の裏に残して、戻ったときにすぐ動かすために使う
   */
  active?: boolean;
  /** ファインダーに当てる写り（LUT）。null なら当てない（docs/capture.md） */
  viewfinderLut?: ViewfinderLut | null;
  /** 使うカメラの向き。省くと back。変えると、カメラをつなぎ直して onCameraReady がもう一度届く（Yoga の position と重ならない名前にする） */
  facing?: CameraPosition;
  /** 表示の倍率（1 が広角）。onCameraReady の zoomOptions から選ぶ。省くと 1 */
  zoom?: number;
  /** 撮るときのフラッシュ。カメラが受け付けないときは光らせない。省くと off */
  flash?: FlashMode;
  /** 長押しで固定しているか。触って合わせたときと、カメラを立ち上げ直したときに届く */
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

/** カメラの今の状態 */
export interface CameraStatusEvent {
  /** 長押しで、ピントと露出を固定しているか */
  locked: boolean;
}

/**
 * ファインダーに当てる写り。size×size×size 個の RGBA（0〜1、A は1）を並べた Float32（リトルエンディアン）を、base64 にしたもの。
 * 並びは .cube と同じで、r が一番速く変わる（src/lut の Lut3D.data と同じ）。
 * 数の配列で渡すと、ズームなど別の設定を変えるたびに、約10万個の数を変換し直して重いので、1つの文字列にする
 */
export interface ViewfinderLut {
  size: number;
  data: string;
}
