/** 玉ぼけにし始める明るさ（sRGB の輝度、0〜1） */
export const HIGHLIGHT_FROM = 0.8;
/** 真っ白な所の光を、ぼかす前に何倍足すか。0 なら玉ぼけにしない */
export const HIGHLIGHT_GAIN = 3;

/**
 * 写真に「深度のぼけ」と「LUT」を当てるシェーダー（SkSL）。
 *
 * 子のシェーダーは、すべて写真の画素の座標で読む（描く側が、写真の大きさの四角に描く）。
 * - photo：元の写真
 * - soft：写真を縮めて少しぼかしたもの。大きくぼかす所で、集める点の間の隙間を埋めるのに使う
 * - depth：深度の画像。白いほど近い。写真と同じ向き・同じ縦横比で、写真の大きさに引き伸ばして渡す
 * - lut：LUTの画像（src/lut/texture.ts の並び）。こちらだけは、LUTの画像の画素の座標で読む
 *
 * ぼけの大きさ（錯乱円の半径）は、ピント面との視差の差に比例させる。
 * 画素ごとに、自分の錯乱円の円板の中から SAMPLES 点を集めて平均する。
 * 集めた点は、その点のぼけが自分まで届くときだけ数える（ピントの合った物が、ぼけた背景ににじまない）。
 * 集めるときは、色をおよそリニアな光に戻し、明るい所を持ち上げてから平均する。明るい点が、丸い玉ぼけとして広がる。
 *
 * uniform の並びを変えたら、lookUniforms も合わせて直す。
 */
export const lookShaderSource = `
uniform shader photo;
uniform shader soft;
uniform shader depth;
uniform shader lut;

uniform float lutSize;
uniform float lutStrength;
uniform float hasDepth;
uniform float focusDepth;
uniform float focusRange;
uniform float cocPerUnit;
uniform float cocLimit;
uniform float softFrom;
uniform float depthScale;
uniform float depthOffset;

const int SAMPLES = 48;
// 玉ぼけ。明るさが HIGHLIGHT_FROM を越えた所を、白で 1 + HIGHLIGHT_GAIN 倍の光にしてから集める（JS の highlightBoost と同じ）
const float HIGHLIGHT_FROM = ${HIGHLIGHT_FROM.toFixed(4)};
const float HIGHLIGHT_GAIN = ${HIGHLIGHT_GAIN.toFixed(4)};
// 黄金角。円板の中に、点を偏りなく並べる
const float GOLDEN_ANGLE = 2.39996323;

half3 lookup(half3 c) {
  float n = lutSize - 1.0;
  float b = clamp(float(c.b), 0.0, 1.0) * n;
  float b0 = floor(b);
  float b1 = min(b0 + 1.0, n);
  float t = b - b0;
  // 層の中の位置。画素の中心（+0.5）を読むので、隣の層の色は混ざらない
  float x = clamp(float(c.r), 0.0, 1.0) * n + 0.5;
  float y = clamp(float(c.g), 0.0, 1.0) * n + 0.5;
  half3 s0 = lut.eval(float2(b0 * lutSize + x, y)).rgb;
  half3 s1 = lut.eval(float2(b1 * lutSize + x, y)).rgb;
  return mix(s0, s1, half(t));
}

// 深度を読む所は、ここだけにする。画像の値を、ピントの計算に使う単位に直す
float depthAt(float2 p) {
  return float(depth.eval(p).r) * depthScale + depthOffset;
}

// 錯乱円の半径（写真の画素）。ピントの幅を越えた視差の差に比例する
float cocAt(float d) {
  return min(max(abs(d - focusDepth) - focusRange, 0.0) * cocPerUnit, cocLimit);
}

// 集める点の色。大きくぼかす所ほど、少しぼかした写真から読む
float4 sourceAt(float2 q, float softness) {
  if (softness <= 0.0) return float4(photo.eval(q));
  if (softness >= 1.0) return float4(soft.eval(q));
  return mix(float4(photo.eval(q)), float4(soft.eval(q)), softness);
}

// 写真の色（sRGB、アルファを掛けた値）を、およそリニアな光にし、明るい所を持ち上げる
float4 lightAt(float2 q, float softness) {
  float4 c = sourceAt(q, softness);
  float a = max(c.a, 0.0001);
  float3 rgb = clamp(c.rgb / a, 0.0, 1.0);
  float luma = dot(rgb, float3(0.2126, 0.7152, 0.0722));
  float3 light = pow(rgb, float3(2.2)) * (1.0 + HIGHLIGHT_GAIN * smoothstep(HIGHLIGHT_FROM, 1.0, luma));
  return float4(light * c.a, c.a);
}

// 集めた光を、写真の色に戻す。持ち上げた明るさは 1 で切る
float4 toColor(float4 light) {
  float a = max(light.a, 0.0001);
  float3 rgb = pow(clamp(light.rgb / a, 0.0, 1.0), float3(1.0 / 2.2));
  return float4(rgb * light.a, light.a);
}

float4 bokeh(float2 p, float coc) {
  float softness = smoothstep(softFrom * 0.5, softFrom, coc);
  // 点と点の間隔のおよそ。届くかどうかの境目を、この幅でなだらかにする
  float spacing = max(coc * 0.26, 1.0);
  float4 sum = lightAt(p, softness);
  float total = 1.0;
  for (int i = 0; i < SAMPLES; i++) {
    float t = (float(i) + 0.5) / float(SAMPLES);
    float r = sqrt(t) * coc;
    float a = float(i) * GOLDEN_ANGLE;
    float2 q = p + float2(cos(a), sin(a)) * r;
    float w = clamp((cocAt(depthAt(q)) - r) / spacing + 1.0, 0.0, 1.0);
    sum += lightAt(q, softness) * w;
    total += w;
  }
  return toColor(sum / total);
}

half4 main(float2 p) {
  half4 color = photo.eval(p);
  if (hasDepth > 0.5) {
    float coc = cocAt(depthAt(p));
    if (coc > 0.5) {
      color = half4(mix(float4(color), bokeh(p, coc), smoothstep(0.5, 1.5, coc)));
    }
  }
  half a = max(color.a, 0.0001);
  half3 rgb = color.rgb / a;
  half3 graded = mix(rgb, lookup(rgb), half(lutStrength));
  return half4(graded * color.a, color.a);
}
`;

/** ぼけを最大にしたときの錯乱円の半径。写真の長い辺に対する割合 */
export const MAX_COC_RATIO = 0.03;
/** ピントの幅を越えてから、この視差の差（深度の単位）で、ぼけが最大になる */
export const COC_SPAN = 0.5;
/** soft の写真のぼかしの強さ（ガウスのσ）。写真の長い辺に対する割合 */
export const SOFT_SIGMA_RATIO = MAX_COC_RATIO * 0.13;
/** 錯乱円の半径がこれ（softのσの何倍か）を越えたら、集める点を soft だけから読む */
const SOFT_FROM_SIGMAS = 4;
/** 距離が分かる深度で、深度の単位の 1 に当たる視差（1/m）。0.5m より近いと 1 を越える */
const ABSOLUTE_DISPARITY_UNIT = 2;

/**
 * 深度の画像の値（0〜1、白いほど近い）を、ピントの計算に使う単位に直す一次式。
 * 単位 = 画像の値 × scale + offset
 */
export interface DepthScale {
  scale: number;
  offset: number;
}

/** 深度の画像の値を、そのまま使う */
export const RAW_DEPTH_SCALE: DepthScale = { scale: 1, offset: 0 };

/** depthScaleFor が読む深度の情報。min と max は、画像の 0 と 1 に当たる視差 */
export interface DepthRange {
  accuracy?: string;
  min?: number;
  max?: number;
}

/**
 * 深度の画像の値を、写真によらず同じ意味の単位に直す式を返す。
 * 距離が分かる深度（accuracy が absolute）で、視差の範囲（1/m）が付いていれば、視差に戻して共通の単位にする。
 * これで、同じスライダーの値なら、どの写真でも同じ視差の差で同じ大きさにぼける。
 * 前後の順だけの深度や、範囲が付いていない深度では、画像の値をそのまま使う。
 */
export function depthScaleFor(depth: DepthRange | null | undefined): DepthScale {
  if (!depth || depth.accuracy !== "absolute") return RAW_DEPTH_SCALE;
  const { min, max } = depth;
  if (typeof min !== "number" || typeof max !== "number" || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
    return RAW_DEPTH_SCALE;
  }
  return { scale: (max - min) / ABSOLUTE_DISPARITY_UNIT, offset: min / ABSOLUTE_DISPARITY_UNIT };
}

/** シェーダーの depthAt と同じ計算 */
export function depthUnit(value: number, s: DepthScale): number {
  return value * s.scale + s.offset;
}

export interface LookUniforms {
  /** LUTの格子の数 */
  lutSize: number;
  /** LUTの効き。0（当てない）〜1 */
  lutStrength: number;
  /** 深度を使うか */
  hasDepth: boolean;
  /** ピントを合わせる深度（depthUnit で直した単位）。大きいほど近い */
  focusDepth: number;
  /** ピントの合う幅。focusDepth からこの差までは、ぼかさない */
  focusRange: number;
  /** ぼけの強さ。0〜1 */
  blurAmount: number;
}

/** 写真ごとに決まる、シェーダーの値 */
export interface LookFrame {
  /** 写真の長い辺（画素） */
  longSide: number;
  depthScale: DepthScale;
}

/** 錯乱円の大きさを決める値（写真の画素） */
export function cocParams(u: Pick<LookUniforms, "blurAmount">, longSide: number): { cocPerUnit: number; cocLimit: number } {
  const cocLimit = Math.max(0, u.blurAmount) * MAX_COC_RATIO * longSide;
  return { cocPerUnit: cocLimit / COC_SPAN, cocLimit };
}

/** シェーダーの uniform を、宣言の順に並べる */
export function lookUniforms(u: LookUniforms, frame: LookFrame): number[] {
  const { cocPerUnit, cocLimit } = cocParams(u, frame.longSide);
  const softFrom = SOFT_FROM_SIGMAS * SOFT_SIGMA_RATIO * frame.longSide;
  return [
    u.lutSize,
    u.lutStrength,
    u.hasDepth ? 1 : 0,
    u.focusDepth,
    u.focusRange,
    cocPerUnit,
    cocLimit,
    softFrom,
    frame.depthScale.scale,
    frame.depthScale.offset,
  ];
}

/**
 * シェーダーの cocAt と同じ計算。錯乱円の半径（写真の画素）を返す。
 * 端末の外で確かめるために、JSでも同じ式を持つ。式を変えたら lookShaderSource も直す。
 */
export function cocRadius(
  depth: number,
  u: Pick<LookUniforms, "focusDepth" | "focusRange" | "blurAmount">,
  longSide: number,
): number {
  const { cocPerUnit, cocLimit } = cocParams(u, longSide);
  return Math.min(Math.max(Math.abs(depth - u.focusDepth) - u.focusRange, 0) * cocPerUnit, cocLimit);
}

/**
 * シェーダーの lightAt と同じ計算（アルファは 1 とする）。sRGB の色（0〜1）を、明るい所を持ち上げたリニアな光にする。
 * 端末の外で確かめるために、JSでも同じ式を持つ。式を変えたら lookShaderSource も直す。
 */
export function highlightBoost(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => Math.min(Math.max(v, 0), 1));
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const t = Math.min(Math.max((luma - HIGHLIGHT_FROM) / (1 - HIGHLIGHT_FROM), 0), 1);
  const gain = 1 + HIGHLIGHT_GAIN * t * t * (3 - 2 * t);
  return [r, g, b].map((v) => Math.pow(v, 2.2) * gain) as [number, number, number];
}
