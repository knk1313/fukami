import { neutralColorBands, neutralLook, type LookParams } from "./builder";

import { MAX_COC_RATIO } from "../render/lookShader";
import { type CropKind } from "./crop";

export { cropRatio, type CropKind } from "./crop";

/**
 * LUTでは表せない、フィルターの効果。強さは 0〜1（0で効かない）。
 * 画面の「フィルターの強さ」で、crop 以外がまとめて弱まる
 */
export interface LookEffects {
  /** 切り出し。写真の向きに合わせて、真ん中から切る */
  crop: CropKind;
  /** 四隅を暗くする（周辺減光） */
  vignette: number;
  /** 局所コントラスト。細かい明暗の差を強めて、立体感を出す */
  clarity: number;
  /** ハイライトのにじみ。明るい所の光が、まわりにうっすら広がる */
  glow: number;
  /** フィルムの粒子 */
  grain: number;
  /** 口径食。画面の端ほど、玉ぼけが猫の目の形に欠ける（明るいレンズの開放の特徴） */
  catsEye: number;
  /** 微細なコントラスト。すぐ隣の画素との明るさの差を強め、細部をくっきり見せる。ぼけた所にはかけない */
  microContrast: number;
  /**
   * 玉ぼけの明るさのむら（レンズの球面収差）。-1〜1、0 でむらのない円。
   * 負は、補正が足りないレンズ（Sonnar 型）：奥のぼけは真ん中が明るく縁がやわらか、手前のぼけは縁が明るい。
   * 正は、補正しすぎたレンズ（バブルボケ）：奥のぼけの縁が明るく、手前のぼけはやわらか
   */
  bokehRim: number;
}

export const neutralEffects: LookEffects = { crop: null, vignette: 0, clarity: 0, glow: 0, grain: 0, catsEye: 0, microContrast: 0, bokehRim: 0 };

/** フィルターの元にしたカメラとレンズ。ぼかしの強さを、実際の数字から決めるのに使う */
export interface LensSpec {
  /** レンズの名前（標準的な組み合わせ） */
  lens: string;
  /** 焦点距離（mm） */
  focalMm: number;
  /** 開放のF値 */
  fNumber: number;
}

/** ぼけを見積もるときの、ピントを合わせる距離（mm）。ポートレートや街角の、2m */
export const SUBJECT_DISTANCE_MM = 2000;
/** 35mm判の長い辺（mm）。フィルムの上のぼけの大きさを、写真の長い辺に対する割合にするために使う */
export const FILM_LONG_SIDE_MM = 36;

/**
 * レンズの数字から、ぼかしの強さ（0〜1）を決める。画面のスライダーの最初の値になる。
 * ピントの距離 s にある被写体に対し、無限遠の背景がフィルムの上でつくる錯乱円の直径は f² ÷ (N × (s − f))。
 * これを、写真の長い辺に対する割合にして、画面の「ぼかしの強さ 1」（錯乱円の半径が長い辺の MAX_COC_RATIO）と比べる
 */
export function blurAmountFor(lens: LensSpec): number {
  const { focalMm: f, fNumber: n } = lens;
  const cocDiameterMm = (f * f) / (n * (SUBJECT_DISTANCE_MM - f));
  const radiusRatio = cocDiameterMm / 2 / FILM_LONG_SIDE_MM;
  return Math.min(1, radiusRatio / MAX_COC_RATIO);
}

/** 最初から入れておくフィルター。実在のカメラや、カメラの種類の写りを目安にした、自分で作るときの出発点にもなる */
export interface LookPreset {
  id: string;
  /** 選択肢に出す名前。写りの種類を表す短い英語にする。id は保存や引き継ぎに使うので、名前を変えても変えない */
  name: string;
  description: string;
  lens: LensSpec;
  params: LookParams;
  effects: LookEffects;
}

export const lookPresets: readonly LookPreset[] = [
  {
    id: "leica-m6",
    name: "Film",
    description:
      "Kodak Portra 400 を目安にした写り。コントラストは少し低く、黒は締めたまま暗部を少し持ち上げ、白はなだらかに淡く飛ばす。肌は明るく、緑は落ち着かせ、細かい粒子を乗せる",
    lens: { lens: "Summicron 50mm f/2", focalMm: 50, fNumber: 2 },
    params: {
      ...neutralLook,
      temperature: 0.06,
      contrast: -0.1,
      tone: 0.25,
      shadowLift: 0.2,
      rolloff: 0.6,
      colorBands: {
        ...neutralColorBands,
        orange: { hue: 0, sat: -0.05, light: 0.05 },
        green: { hue: -5, sat: -0.1, light: 0 },
        blue: { hue: -4, sat: -0.05, light: 0 },
      },
    },
    // Portra はハレーション防止層があるので、光のにじみは弱くする
    effects: { ...neutralEffects, glow: 0.15, grain: 0.35, vignette: 0.25, catsEye: 0.4, bokehRim: -0.5 },
  },
  {
    id: "rangefinder",
    name: "Classic",
    description:
      "デジタルのレンジファインダー機を目安にした写り。中間の明暗をはっきりさせて黒を深くし、白はなだらかに飛ばす。赤と空は深く、緑は落ち着かせ、肌は明るく保つ",
    lens: { lens: "50mm f/1.4", focalMm: 50, fNumber: 1.4 },
    params: {
      ...neutralLook,
      temperature: 0.03,
      tone: 0.5,
      rolloff: 0.7,
      colorBands: {
        ...neutralColorBands,
        red: { hue: -4, sat: 0.05, light: -0.25 },
        orange: { hue: 0, sat: -0.05, light: 0.05 },
        yellow: { hue: -6, sat: -0.15, light: 0 },
        green: { hue: 8, sat: -0.2, light: -0.25 },
        aqua: { hue: 0, sat: 0.05, light: -0.1 },
        blue: { hue: -4, sat: 0.05, light: -0.2 },
      },
    },
    effects: { ...neutralEffects, vignette: 0.45, clarity: 0.2, catsEye: 0.7, microContrast: 0.5, bokehRim: 0.6 },
  },
  {
    id: "rangefinder-mono",
    name: "Mono",
    description:
      "白黒専用のデジタル機を目安にした写り。黄色のフィルターで空を少し暗くし、肌を明るく残す。中間の明暗をはっきりさせ、白はなだらかに飛ばし、細かい粒子を乗せる",
    lens: { lens: "50mm f/2", focalMm: 50, fNumber: 2 },
    params: {
      ...neutralLook,
      monochrome: 1,
      monoFilter: { hue: 50, amount: 0.5 },
      tone: 0.6,
      rolloff: 0.6,
      shadowLift: 0.02,
    },
    effects: { ...neutralEffects, vignette: 0.4, clarity: 0.2, catsEye: 0.6, microContrast: 0.6, grain: 0.3, bokehRim: -0.5 },
  },
];
