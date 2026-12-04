import type { Lut3D, Rgb } from "./types";

/** 色の片寄せ（スプリットトーン）。暗部か明部に、色相 hue の色を amount だけ足す */
export interface ToneTint {
  /** 色相（度）。0が赤、120が緑、240が青 */
  hue: number;
  /** 強さ。0〜1 */
  amount: number;
}

/**
 * 自分でLUTを作るときの調整の値。0（ToneTint は amount が0）のとき、色を変えない。
 * 計算は src/lut/builder.ts の applyLook の順に行う。
 */
export interface LookParams {
  /** 露出（段）。-2〜2 */
  exposure: number;
  /** 色温度。-1（青寄り）〜1（黄色寄り） */
  temperature: number;
  /** 色かぶり。-1（緑寄り）〜1（赤紫寄り） */
  tint: number;
  /** コントラスト。-1〜1 */
  contrast: number;
  /** 彩度。-1（白黒）〜1 */
  saturation: number;
  /** 暗部の色 */
  shadows: ToneTint;
  /** 明部の色 */
  highlights: ToneTint;
  /** 黒を持ち上げて、フィルムのような眠さを出す。0〜1 */
  fade: number;
  /** ハイライトを、なだらかに飛ばす。明るい所ほど、少しずつ抑える。0〜1 */
  shoulder: number;
  /** 暗部を持ち上げる。黒の一点ではなく、暗い所全体を明るくする（fade との違い）。0〜1 */
  shadowLift: number;
}

export const neutralLook: LookParams = {
  exposure: 0,
  temperature: 0,
  tint: 0,
  contrast: 0,
  saturation: 0,
  shadows: { hue: 200, amount: 0 },
  highlights: { hue: 40, amount: 0 },
  fade: 0,
  shoulder: 0,
  shadowLift: 0,
};

/** 値の範囲。画面の調整と、読み込んだ値の検査に使う */
export const lookRanges = {
  exposure: [-2, 2],
  temperature: [-1, 1],
  tint: [-1, 1],
  contrast: [-1, 1],
  saturation: [-1, 1],
  fade: [0, 1],
  shoulder: [0, 1],
  shadowLift: [0, 1],
  toneAmount: [0, 1],
} as const;

const LUMA: Rgb = [0.2126, 0.7152, 0.0722];
/** ハイライトを抑え始める明るさ */
const SHOULDER_FROM = 0.5;
/** shoulder が1のとき、真っ白をどれだけ下げるか */
const SHOULDER_MAX = 0.15;
/** shadowLift が1のとき、黒をどれだけ持ち上げるか（明るくなるほど効きが弱まる） */
const SHADOW_LIFT_MAX = 0.1;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function toLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function toEncoded(v: number): number {
  const c = v < 0 ? 0 : v;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
}

function luma(c: Rgb): number {
  return c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
}

/** 色相から、明るさの偏りのない色の向き（合計0のRGB）を作る */
function hueDirection(hue: number): Rgb {
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  const rgb: Rgb =
    h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return [rgb[0] - mean, rgb[1] - mean, rgb[2] - mean];
}

/**
 * 1色に調整を当てる。入力と出力は、sRGBの値（0〜1）。
 * 露出と色温度は光の量として（線形で）、それ以外は見た目の値のまま計算する。
 */
export function applyLook(params: LookParams, input: Rgb): [number, number, number] {
  // 1. 露出と色温度・色かぶり（線形の光の量にかける）
  const gain = 2 ** params.exposure;
  const wb: Rgb = [1 + 0.12 * params.temperature, 1 - 0.06 * params.tint, 1 - 0.12 * params.temperature];
  let c: [number, number, number] = [0, 1, 2].map((i) => clamp01(toEncoded(toLinear(input[i]) * gain * wb[i]))) as [
    number,
    number,
    number,
  ];

  // 2. コントラスト（0.5を中心に、傾きを変える）
  const k = 1 + params.contrast;
  c = c.map((v) => clamp01(0.5 + (v - 0.5) * k)) as [number, number, number];

  // 2.5 ハイライトのなだらかな飛びと、暗部の持ち上げ（見た目の値のまま、なめらかな重みで足し引きする）
  c = c.map((v) => {
    const shoulderWeight = smoothstep(SHOULDER_FROM, 1, v);
    const lifted = v + params.shadowLift * SHADOW_LIFT_MAX * (1 - v) ** 2;
    return clamp01(lifted - params.shoulder * SHOULDER_MAX * shoulderWeight);
  }) as [number, number, number];

  // 3. 彩度（明るさを保ったまま、灰色との距離を変える）
  const y = luma(c);
  const s = 1 + params.saturation;
  c = c.map((v) => clamp01(y + (v - y) * s)) as [number, number, number];

  // 4. 暗部と明部の色（明るさの偏りのない向きに足すので、明るさはほぼ変わらない）
  const y2 = luma(c);
  const sd = hueDirection(params.shadows.hue);
  const hd = hueDirection(params.highlights.hue);
  const ws = (1 - y2) ** 2 * params.shadows.amount * 0.25;
  const wh = y2 ** 2 * params.highlights.amount * 0.25;
  c = c.map((v, i) => clamp01(v + sd[i] * ws + hd[i] * wh)) as [number, number, number];

  // 5. フェード（黒を持ち上げる）
  const lift = params.fade * 0.12;
  c = c.map((v) => lift + v * (1 - lift)) as [number, number, number];

  return c;
}

/** 調整の値から、3次元のLUTを作る。size は格子の数（33が一般的） */
export function buildLut(params: LookParams, size = 33, title = ""): Lut3D {
  if (!Number.isInteger(size) || size < 2) throw new Error("size は2以上の整数にしてください");
  const data = new Float32Array(size * size * size * 3);
  const n = size - 1;
  let o = 0;
  for (let bi = 0; bi < size; bi++) {
    for (let gi = 0; gi < size; gi++) {
      for (let ri = 0; ri < size; ri++) {
        const out = applyLook(params, [ri / n, gi / n, bi / n]);
        data[o++] = out[0];
        data[o++] = out[1];
        data[o++] = out[2];
      }
    }
  }
  return { title, size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
}

const lutCache = new WeakMap<LookParams, Lut3D>();

/**
 * 同じ params（同じ参照）のLUTを覚えておく。用意したフィルターを選び直すとき、作り直さず、すぐ返す。
 * 返したLUTは書き換えない前提。スライダーで作る、新しい params は覚えない（一度きりのため）
 */
export function buildLutCached(params: LookParams, size = 33): Lut3D {
  const hit = lutCache.get(params);
  if (hit && hit.size === size) return hit;
  const made = buildLut(params, size);
  lutCache.set(params, made);
  return made;
}
