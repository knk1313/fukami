import { baseLut, type BaseLutId } from "./base";
import { sampleLut } from "./sample";
import type { Lut3D, Rgb } from "./types";

/** 色の片寄せ（スプリットトーン）。暗部か明部に、色相 hue の色を amount だけ足す */
export interface ToneTint {
  /** 色相（度）。0が赤、120が緑、240が青 */
  hue: number;
  /** 強さ。0〜1 */
  amount: number;
}

/** 色相の帯の名前。OKLab の色相で、赤から順に並べる */
export const colorBandNames = ["red", "orange", "yellow", "green", "aqua", "blue", "magenta"] as const;
export type ColorBandName = (typeof colorBandNames)[number];

/** 色相の帯ごとの調整。灰色（色のない所）は、どの値でも変わらない */
export interface ColorBand {
  /** 色相を回す角度（度）。正で、赤→黄→緑→青の向きに回る。-30〜30 */
  hue: number;
  /** 鮮やかさ。-1（灰色）〜1（2倍） */
  sat: number;
  /** 明るさ。-1（暗く）〜1（明るく）。鮮やかな色ほど効く */
  light: number;
}

export type ColorBands = Record<ColorBandName, ColorBand>;

/**
 * 帯の真ん中の色相（OKLab の色相、度）。
 * 純色のおよその位置：赤 29、黄 110、緑 142、シアン 195、青 264、マゼンタ 328。
 * orange は肌の色（およそ 40〜70）を含む
 */
export const colorBandHues: Record<ColorBandName, number> = {
  red: 25,
  orange: 60,
  yellow: 100,
  green: 145,
  aqua: 200,
  blue: 255,
  magenta: 320,
};

const zeroBand: ColorBand = { hue: 0, sat: 0, light: 0 };

export const neutralColorBands: ColorBands = {
  red: zeroBand,
  orange: zeroBand,
  yellow: zeroBand,
  green: zeroBand,
  aqua: zeroBand,
  blue: zeroBand,
  magenta: zeroBand,
};

/**
 * 自分でLUTを作るときの調整の値。0（ToneTint は amount が0）のとき、色を変えない。
 * 計算は src/lut/builder.ts の applyLook の順に行う。
 */
export interface LookParams {
  /** 色の元にするフィルムの表。最初の段（露出より前）で当てる。省くか null で、当てない */
  base?: BaseLutId | null;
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
  /**
   * フィルムのようなS字の階調。中間の明暗の差を強め、黒と白の近くはなだらかに寝かせる。
   * フィルムやカメラの階調と同じく、RGBのそれぞれに当てる（中間の色は少し濃くなる）。0〜1
   */
  tone: number;
  /**
   * ハイライトのロールオフ。白に近づく明るい色を、色相を保ったまま白へ寄せ、真っ白を少し下げる。
   * 夕焼けの空などが、黄色や水色のまま切れて平らになるのを防ぐ。0〜1
   */
  rolloff: number;
  /** 色相の帯ごとの色づくり */
  colorBands: ColorBands;
  /**
   * 白黒。1で、色をなくして明るさだけにする。0〜1。
   * 白黒にしてから、コントラストやS字の階調などを当てる（白黒の階調として効く）
   */
  monochrome: number;
  /**
   * 白黒のときに、レンズの前に置く色のフィルター。hue の色の光を通し、その反対の色を暗く写す。
   * 黄（60）やオレンジ（30）で青空が暗くなり、雲が浮く。amount は 0〜1
   */
  monoFilter: ToneTint;
}

export const neutralLook: LookParams = {
  base: null,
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
  tone: 0,
  rolloff: 0,
  colorBands: neutralColorBands,
  monochrome: 0,
  monoFilter: { hue: 60, amount: 0 },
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
  tone: [0, 1],
  rolloff: [0, 1],
  bandHue: [-30, 30],
  bandSat: [-1, 1],
  bandLight: [-1, 1],
  monochrome: [0, 1],
} as const;

const LUMA: Rgb = [0.2126, 0.7152, 0.0722];

type Vec3 = [number, number, number];
/** ハイライトを抑え始める明るさ */
const SHOULDER_FROM = 0.5;
/** shoulder が1のとき、真っ白をどれだけ下げるか */
const SHOULDER_MAX = 0.15;
/** shadowLift が1のとき、黒をどれだけ持ち上げるか（明るくなるほど効きが弱まる） */
const SHADOW_LIFT_MAX = 0.1;
/** S字の階調の支点（sRGB の見た目の値）。これより暗い所は暗く、明るい所は明るくなる */
const TONE_PIVOT = 0.5;
/** tone が1のとき、支点での傾き。黒と白の近くでは、傾きが0に向かって寝る */
const TONE_SLOPE_MAX = 1.6;
/** ハイライトのロールオフを始める明るさ（見た目の値の輝度）。鮮やかで明るい黄色（およそ0.8）は、ほぼ淡くしない */
const ROLLOFF_FROM = 0.8;
/** rolloff が1のとき、真っ白の手前の色を、どれだけ白に寄せるか */
const ROLLOFF_BLEACH = 0.6;
/** rolloff が1のとき、真っ白をどれだけ下げるか（紙の白） */
const ROLLOFF_WHITE = 0.04;
/** 色相の帯の重みが0になる、真ん中からの角度 */
const BAND_WIDTH_DEG = 60;
/** light が1のとき、鮮やかな色の明るさ（OKLab の L）をどれだけ動かすか */
const BAND_LIGHT_MAX = 0.08;
/** この彩度（OKLab の C）より鮮やかな色で、light が満額効く */
const BAND_LIGHT_CHROMA = 0.1;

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

/** 色相の、いちばん鮮やかな色（0〜1のRGB） */
function hueColor(hue: number): Vec3 {
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = 1 - Math.abs((h % 2) - 1);
  return h < 1 ? [1, x, 0] : h < 2 ? [x, 1, 0] : h < 3 ? [0, 1, x] : h < 4 ? [0, x, 1] : h < 5 ? [x, 0, 1] : [1, 0, x];
}

/**
 * 光の量（リニア）の色を、色のフィルター越しの白黒の明るさにする。
 * フィルターがRGBそれぞれを通す割合を掛けてから輝度を取り、灰色の明るさが変わらないように割り戻す
 */
export function monoLuminance(linear: Rgb, filter: ToneTint): number {
  const col = hueColor(filter.hue);
  const k = Math.min(Math.max(filter.amount, 0), 1);
  const t: Vec3 = [1 - k * (1 - col[0]), 1 - k * (1 - col[1]), 1 - k * (1 - col[2])];
  const norm = luma(t);
  return luma([linear[0] * t[0], linear[1] * t[1], linear[2] * t[2]]) / (norm > 0 ? norm : 1);
}

/** 色相から、明るさの偏りのない色の向き（合計0のRGB）を作る */
function hueDirection(hue: number): Rgb {
  const rgb = hueColor(hue);
  const mean = (rgb[0] + rgb[1] + rgb[2]) / 3;
  return [rgb[0] - mean, rgb[1] - mean, rgb[2] - mean];
}

/** リニアな sRGB を OKLab に */
function linearToOklab([r, g, b]: Rgb): Vec3 {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** OKLab をリニアな sRGB に（範囲の外の値も、そのまま返す） */
function oklabToLinear([L, a, b]: Rgb): Vec3 {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function inGamut(c: Rgb): boolean {
  const e = 1e-6;
  return c[0] >= -e && c[0] <= 1 + e && c[1] >= -e && c[1] <= 1 + e && c[2] >= -e && c[2] <= 1 + e;
}

/**
 * OKLab の色を、sRGB に収めて、見た目の値（0〜1）で返す。
 * 収まらないときは、明るさと色相を保ったまま、鮮やかさだけを下げる（色ごとに切ると、色相がずれるため）
 */
function oklabToEncoded(lab: Rgb): Vec3 {
  const L = Math.min(Math.max(lab[0], 0), 1);
  let lin = oklabToLinear([L, lab[1], lab[2]]);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 8; i++) {
      const k = (lo + hi) / 2;
      if (inGamut(oklabToLinear([L, lab[1] * k, lab[2] * k]))) lo = k;
      else hi = k;
    }
    lin = oklabToLinear([L, lab[1] * lo, lab[2] * lo]);
  }
  return [clamp01(toEncoded(lin[0])), clamp01(toEncoded(lin[1])), clamp01(toEncoded(lin[2]))];
}

/**
 * S字の階調（0と1は動かさずに曲げる）。
 * 支点 TONE_PIVOT より暗い側は (x/p)^a、明るい側は 1 − (1 − p)((1 − x)/(1 − p))^a。支点での傾きは a
 */
export function toneCurve(x: number, amount: number): number {
  if (amount <= 0) return x;
  const a = 1 + (TONE_SLOPE_MAX - 1) * Math.min(amount, 1);
  const p = TONE_PIVOT;
  const v = Math.min(Math.max(x, 0), 1);
  return v < p ? p * (v / p) ** a : 1 - (1 - p) * ((1 - v) / (1 - p)) ** a;
}

const bandCenters = colorBandNames.map((name) => colorBandHues[name]);

function hasBands(bands: ColorBands): boolean {
  return colorBandNames.some((n) => bands[n].hue !== 0 || bands[n].sat !== 0 || bands[n].light !== 0);
}

/**
 * 色相の帯ごとの調整を、OKLab の色に当てる。
 * 帯の重みは、真ん中からの角度が BAND_WIDTH_DEG で0になる cos²。合計が1になるように割り、隣の帯となめらかにつなぐ
 * （LUTの格子点ごとに呼ぶので、配列を作らずに足し合わせる）
 */
function applyBands(lab: Rgb, bands: ColorBands): Vec3 {
  const [L, a, b] = lab;
  const chroma = Math.hypot(a, b);
  if (chroma < 1e-6) return [L, a, b];
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  let sum = 0;
  let dh = 0;
  let ds = 0;
  let dl = 0;
  for (let i = 0; i < bandCenters.length; i++) {
    const d = Math.abs(((((h - bandCenters[i]) % 360) + 540) % 360) - 180);
    if (d >= BAND_WIDTH_DEG) continue;
    const c = Math.cos((Math.PI / 2) * (d / BAND_WIDTH_DEG));
    const w = c * c;
    const band = bands[colorBandNames[i]];
    sum += w;
    dh += w * band.hue;
    ds += w * band.sat;
    dl += w * band.light;
  }
  if (sum > 0) {
    dh /= sum;
    ds /= sum;
    dl /= sum;
  }
  const h2 = ((h + dh) * Math.PI) / 180;
  const c2 = chroma * Math.max(0, 1 + ds);
  const L2 = L + dl * BAND_LIGHT_MAX * Math.min(1, chroma / BAND_LIGHT_CHROMA);
  return [L2, c2 * Math.cos(h2), c2 * Math.sin(h2)];
}

/** 色相の帯の調整を、OKLab で当てる */
function applyBandsEncoded(c: Rgb, bands: ColorBands): Vec3 {
  const lab = linearToOklab([toLinear(c[0]), toLinear(c[1]), toLinear(c[2])]);
  return oklabToEncoded(applyBands(lab, bands));
}

/**
 * ハイライトのロールオフ。輝度が ROLLOFF_FROM を越えたら、
 * 色を、最も明るい色の値の白へ寄せ（色相は変えずに淡くする）、真っ白を少し下げる
 */
function applyRolloff(c: Rgb, amount: number): Vec3 {
  const w = smoothstep(ROLLOFF_FROM, 1, luma(c)) * amount;
  if (w <= 0) return [c[0], c[1], c[2]];
  const m = Math.max(c[0], c[1], c[2]);
  const bleach = w * ROLLOFF_BLEACH;
  const scale = 1 - ROLLOFF_WHITE * w * w;
  return c.map((v) => clamp01((v + (m - v) * bleach) * scale)) as Vec3;
}

/** buildLut のループで格子点ごとに変わらない値を、あらかじめ計算しておく */
interface PreparedLook {
  base: Lut3D | null;
  gainR: number;
  gainG: number;
  gainB: number;
  monochrome: number;
  monoFilter: ToneTint;
  contrastK: number;
  shadowLift: number;
  shoulder: number;
  tone: number;
  bands: ColorBands | null;
  saturationS: number;
  rolloff: number;
  sd: Rgb;
  hd: Rgb;
  shadowAmount: number;
  highlightAmount: number;
  lift: number;
}

function prepareLook(params: LookParams): PreparedLook {
  const gain = 2 ** params.exposure;
  const bands = params.colorBands ?? neutralColorBands;
  return {
    // 知らない名前は、当てない
    base: params.base === "portra400" ? baseLut(params.base) : null,
    gainR: gain * (1 + 0.12 * params.temperature),
    gainG: gain * (1 - 0.06 * params.tint),
    gainB: gain * (1 - 0.12 * params.temperature),
    monochrome: params.monochrome,
    monoFilter: params.monoFilter,
    contrastK: 1 + params.contrast,
    shadowLift: params.shadowLift,
    shoulder: params.shoulder,
    tone: params.tone,
    bands: hasBands(bands) ? bands : null,
    saturationS: 1 + params.saturation,
    rolloff: params.rolloff,
    sd: hueDirection(params.shadows.hue),
    hd: hueDirection(params.highlights.hue),
    shadowAmount: params.shadows.amount * 0.25,
    highlightAmount: params.highlights.amount * 0.25,
    lift: params.fade * 0.12,
  };
}

function applyPreparedLook(p: PreparedLook, rIn: number, gIn: number, bIn: number): [number, number, number] {
  // 0. フィルムの色の表（あれば、その結果を入力にする）
  if (p.base !== null) [rIn, gIn, bIn] = sampleLut(p.base, [rIn, gIn, bIn]);

  // 1. 露出と色温度・色かぶり（線形の光の量にかける）
  const lr = toLinear(rIn) * p.gainR;
  const lg = toLinear(gIn) * p.gainG;
  const lb = toLinear(bIn) * p.gainB;
  let r = clamp01(toEncoded(lr));
  let g = clamp01(toEncoded(lg));
  let b = clamp01(toEncoded(lb));

  // 1.5 白黒（光の量のまま、色のフィルター越しの明るさにする）
  if (p.monochrome > 0) {
    const y = clamp01(toEncoded(monoLuminance([lr, lg, lb], p.monoFilter)));
    const m = Math.min(p.monochrome, 1);
    r += (y - r) * m;
    g += (y - g) * m;
    b += (y - b) * m;
  }

  // 2. コントラスト（0.5を中心に、傾きを変える）
  if (p.contrastK !== 1) {
    r = clamp01(0.5 + (r - 0.5) * p.contrastK);
    g = clamp01(0.5 + (g - 0.5) * p.contrastK);
    b = clamp01(0.5 + (b - 0.5) * p.contrastK);
  }

  // 2.5 ハイライトのなだらかな飛びと、暗部の持ち上げ（見た目の値のまま、なめらかな重みで足し引きする）
  if (p.shadowLift !== 0 || p.shoulder !== 0) {
    const sr = p.shoulder * SHOULDER_MAX;
    const sl = p.shadowLift * SHADOW_LIFT_MAX;
    r = clamp01(r + sl * (1 - r) ** 2 - sr * smoothstep(SHOULDER_FROM, 1, r));
    g = clamp01(g + sl * (1 - g) ** 2 - sr * smoothstep(SHOULDER_FROM, 1, g));
    b = clamp01(b + sl * (1 - b) ** 2 - sr * smoothstep(SHOULDER_FROM, 1, b));
  }

  // 2.7 S字の階調（RGBのそれぞれに）
  if (p.tone > 0) {
    r = toneCurve(r, p.tone);
    g = toneCurve(g, p.tone);
    b = toneCurve(b, p.tone);
  }

  // 2.8 色相の帯ごとの色づくり（OKLab で、明るさ・鮮やかさ・色相を分けて当てる）
  if (p.bands !== null) {
    [r, g, b] = applyBandsEncoded([r, g, b], p.bands);
  }

  // 3. 彩度（明るさを保ったまま、灰色との距離を変える）
  if (p.saturationS !== 1) {
    const y = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
    r = clamp01(y + (r - y) * p.saturationS);
    g = clamp01(y + (g - y) * p.saturationS);
    b = clamp01(y + (b - y) * p.saturationS);
  }

  // 3.5 ハイライトのロールオフ（白に近い明るい色を、色相を保ったまま白へ）
  if (p.rolloff > 0) {
    [r, g, b] = applyRolloff([r, g, b], p.rolloff);
  }

  // 4. 暗部と明部の色（明るさの偏りのない向きに足すので、明るさはほぼ変わらない）
  if (p.shadowAmount !== 0 || p.highlightAmount !== 0) {
    const y2 = r * LUMA[0] + g * LUMA[1] + b * LUMA[2];
    const ws = (1 - y2) ** 2 * p.shadowAmount;
    const wh = y2 ** 2 * p.highlightAmount;
    r = clamp01(r + p.sd[0] * ws + p.hd[0] * wh);
    g = clamp01(g + p.sd[1] * ws + p.hd[1] * wh);
    b = clamp01(b + p.sd[2] * ws + p.hd[2] * wh);
  }

  // 5. フェード（黒を持ち上げる）
  if (p.lift !== 0) {
    const scale = 1 - p.lift;
    r = p.lift + r * scale;
    g = p.lift + g * scale;
    b = p.lift + b * scale;
  }

  return [r, g, b];
}

/**
 * 1色に調整を当てる。入力と出力は、sRGBの値（0〜1）。
 * 露出と色温度は光の量として（線形で）、それ以外は見た目の値のまま計算する。
 */
export function applyLook(params: LookParams, input: Rgb): [number, number, number] {
  return applyPreparedLook(prepareLook(params), input[0], input[1], input[2]);
}

/** 調整の値から、3次元のLUTを作る。size は格子の数（33が一般的） */
export function buildLut(params: LookParams, size = 33, title = ""): Lut3D {
  if (!Number.isInteger(size) || size < 2) throw new Error("size は2以上の整数にしてください");
  const prepared = prepareLook(params);
  const data = new Float32Array(size * size * size * 3);
  const n = size - 1;
  let o = 0;
  for (let bi = 0; bi < size; bi++) {
    const bv = bi / n;
    for (let gi = 0; gi < size; gi++) {
      const gv = gi / n;
      for (let ri = 0; ri < size; ri++) {
        const out = applyPreparedLook(prepared, ri / n, gv, bv);
        data[o++] = out[0];
        data[o++] = out[1];
        data[o++] = out[2];
      }
    }
  }
  return { title, size, domainMin: [0, 0, 0], domainMax: [1, 1, 1], data };
}

const lutCache = new WeakMap<LookParams, Map<number, Lut3D>>();

/**
 * 同じ params（同じ参照）と格子の数のLUTを覚えておく。用意したフィルターを選び直すとき、作り直さず、すぐ返す。
 * 返したLUTは書き換えない前提。params が使われなくなれば、一緒に消える
 */
export function buildLutCached(params: LookParams, size = 33): Lut3D {
  const sizes = lutCache.get(params) ?? new Map<number, Lut3D>();
  const hit = sizes.get(size);
  if (hit) return hit;
  const made = buildLut(params, size);
  sizes.set(size, made);
  lutCache.set(params, sizes);
  return made;
}
