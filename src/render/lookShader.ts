import { cropRatio, type CropKind } from "../lut/crop";

/** 局所コントラストの強さ。clarity が1のとき、細かい明暗を何倍にするか */
export const CLARITY_GAIN = 1.5;
/** 光のにじみの強さ。glow が1のとき、集めた光を何倍にして足すか */
export const GLOW_GAIN = 0.9;
/** 光のにじみを集める半径。soft の「大きくぼかす所の目安」（softFrom）の何倍か */
export const GLOW_RADIUS_PER_SOFT_FROM = 0.8;
/**
 * 周辺減光の強さ。vignette が1のとき、四隅を何段（光の量の半分を1段）暗くするか。
 * 明るいレンズの開放の四隅は、およそ1.5〜2段落ちる
 */
export const VIGNETTE_STOPS = 1.8;
/** 粒子の強さ。grain が1のとき、明るさ（0〜1）にどれだけの幅でノイズを足すか */
export const GRAIN_MAX = 0.2;
/**
 * 粒子の大きい粒（色素雲のかたまり）の大きさ。写真の長い辺に対する割合。細かい粒は、この半分。
 * 35mm判の長い辺（36mm）で、大きい粒は約18µm、細かい粒は約9µm。カラーネガの色素雲は1〜6µm、
 * かたまりで10µmほど、見える粒は6〜30µmなので、その中の細かい側にする（4032pxで約2px と 1px）
 */
export const GRAIN_SIZE_RATIO = 0.0005;
/** 粒子がいちばん強く見える明るさ。カラーネガは、中間より少し暗い所で粒子が目立つ */
export const GRAIN_PEAK = 0.4;
/** 口径食の強さ。catsEye が1のとき、四隅の玉ぼけを、画面の真ん中へ向かう向きにどれだけ縮めるか（割合） */
export const CATS_EYE_MAX = 0.6;
/** 微細なコントラストの強さ。microContrast が1のとき、細かい明暗の差を何倍足すか */
export const MICRO_CONTRAST_GAIN = 1.2;
/** 微細なコントラストで、足す差の上限（明るさ 0〜1）。強い輪郭に白い縁が出ないようにする */
export const MICRO_CONTRAST_LIMIT = 0.05;
/** 微細なコントラストで、まわりの明るさを読む距離（写真の画素） */
export const MICRO_CONTRAST_RADIUS = 1.5;

/**
 * 玉ぼけの明るさのむら（球面収差）。bokehRim が1のとき、ピントより奥のぼけの縁を、真ん中の何倍まで明るくするか（足す分）。
 * 縁が明るいのは、球面収差を補正しすぎたレンズ（Meyer-Optik Trioplan などの「バブルボケ」）の奥のぼけ
 */
export const BOKEH_RIM_GAIN = 1.0;
/**
 * bokehRim が -1 のとき、ピントより奥のぼけの縁を、真ん中に比べてどれだけ暗くするか（引く分）。
 * 縁がやわらかく真ん中が明るいのは、球面収差の補正が足りないレンズ（Zeiss Sonnar 50mm f/1.5 など）の奥のぼけ。
 * どちらのレンズも、ピントより手前のぼけは、奥と逆の明るさのむらになる
 */
export const BOKEH_CENTER_FALLOFF = 0.8;
/** 縁を明るくし始める位置（ぼけの半径に対する割合） */
export const BOKEH_RIM_FROM = 0.7;

/** 玉ぼけにし始める明るさ（sRGB の輝度、0〜1） */
export const HIGHLIGHT_FROM = 0.8;
/** 真っ白な所の光を、ぼかす前に何倍足すか。0 なら玉ぼけにしない */
export const HIGHLIGHT_GAIN = 3;
/** 光を広げ始める明るさ（リニアな光）。HIGHLIGHT_FROM を光の量にしたもの */
export const HIGHLIGHT_KNEE = Math.pow(HIGHLIGHT_FROM, 2.2);
/** 白（1 + HIGHLIGHT_GAIN）が、HIGHLIGHT_KNEE から 1 までの幅の何倍の所にあるか */
const HIGHLIGHT_SPAN = (1 + HIGHLIGHT_GAIN - HIGHLIGHT_KNEE) / (1 - HIGHLIGHT_KNEE);

/** ぼけを集める点の数。保存と、止まっているときのプレビューに使う */
export const MAX_SAMPLES = 48;
/** スライダーを動かしている間のプレビューで、ぼけを集める点の数。粗くなる分は、点の間隔に合わせてなだらかにつなぐ */
export const FAST_SAMPLES = 20;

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
 * 画素ごとに、自分の錯乱円の円板の中から sampleCount 点（多くて SAMPLES 点）を集めて平均する。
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
uniform float vignette;
uniform float clarity;
uniform float glow;
uniform float grain;
uniform float grainSize;
uniform float frameCx;
uniform float frameCy;
uniform float frameRadius;
uniform float catsEye;
uniform float microContrast;
uniform float bokehRim;
uniform float sampleCount;

const int SAMPLES = ${MAX_SAMPLES};
// 玉ぼけ。明るさが HIGHLIGHT_FROM を越えた所を、白で 1 + HIGHLIGHT_GAIN 倍の光に広げてから集め、集めた後で白へ収める
const float HIGHLIGHT_FROM = ${HIGHLIGHT_FROM.toFixed(4)};
const float HIGHLIGHT_KNEE = ${HIGHLIGHT_KNEE.toFixed(4)};
const float HIGHLIGHT_SPAN = ${HIGHLIGHT_SPAN.toFixed(4)};
// 効果の強さの目盛り（JS の定数と同じ値を渡す）
const float CLARITY_GAIN = ${CLARITY_GAIN.toFixed(4)};
const float GLOW_GAIN = ${GLOW_GAIN.toFixed(4)};
const float GLOW_RADIUS_PER_SOFT_FROM = ${GLOW_RADIUS_PER_SOFT_FROM.toFixed(4)};
const float VIGNETTE_STOPS = ${VIGNETTE_STOPS.toFixed(4)};
const float GRAIN_MAX = ${GRAIN_MAX.toFixed(4)};
const float GRAIN_PEAK = ${GRAIN_PEAK.toFixed(4)};
// なめらかにつないだ乱数は、格子点の乱数より揺れが小さいので、同じ grain で同じくらいに見えるように強める
const float GRAIN_NORMALIZE = 1.6;
const float CATS_EYE_MAX = ${CATS_EYE_MAX.toFixed(4)};
const float MICRO_CONTRAST_GAIN = ${MICRO_CONTRAST_GAIN.toFixed(4)};
const float MICRO_CONTRAST_LIMIT = ${MICRO_CONTRAST_LIMIT.toFixed(4)};
const float MICRO_CONTRAST_RADIUS = ${MICRO_CONTRAST_RADIUS.toFixed(4)};
const float BOKEH_RIM_GAIN = ${BOKEH_RIM_GAIN.toFixed(4)};
const float BOKEH_CENTER_FALLOFF = ${BOKEH_CENTER_FALLOFF.toFixed(4)};
const float BOKEH_RIM_FROM = ${BOKEH_RIM_FROM.toFixed(4)};
const float3 LUMA = float3(0.2126, 0.7152, 0.0722);
// 黄金角。円板の中に、点を偏りなく並べる
const float GOLDEN_ANGLE = 2.39996323;

float3 lookup(float3 c) {
  float n = lutSize - 1.0;
  float b = clamp(c.b, 0.0, 1.0) * n;
  float b0 = floor(b);
  float b1 = min(b0 + 1.0, n);
  float t = b - b0;
  // 層の中の位置。画素の中心（+0.5）を読むので、隣の層の色は混ざらない
  float x = clamp(c.r, 0.0, 1.0) * n + 0.5;
  float y = clamp(c.g, 0.0, 1.0) * n + 0.5;
  float3 s0 = float3(lut.eval(float2(b0 * lutSize + x, y)).rgb);
  float3 s1 = float3(lut.eval(float2(b1 * lutSize + x, y)).rgb);
  return mix(s0, s1, t);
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

// 明るい所の光を、白で 1 + HIGHLIGHT_GAIN 倍まで広げる（JS の highlightBoost と同じ）。
// y はリニアな光の明るさ。HIGHLIGHT_KNEE より下は変えない。shoulderY のちょうど逆なので、
// 平らな明るい所は、集めて戻すと元の明るさになる。点のような光だけが、まわりへ広がって玉ぼけになる
float expandY(float y) {
  if (y <= HIGHLIGHT_KNEE) return y;
  float t = min((y - HIGHLIGHT_KNEE) / (1.0 - HIGHLIGHT_KNEE), 1.0);
  float w2 = HIGHLIGHT_SPAN * HIGHLIGHT_SPAN;
  float u = (sqrt((1.0 - t) * (1.0 - t) + 4.0 * t / w2) - (1.0 - t)) * w2 * 0.5;
  return HIGHLIGHT_KNEE + (1.0 - HIGHLIGHT_KNEE) * u;
}

// 広げた光を、白へなだらかに収める（拡張 Reinhard。JS の highlightShoulder と同じ）。1 + HIGHLIGHT_GAIN でちょうど白
float shoulderY(float x) {
  if (x <= HIGHLIGHT_KNEE) return x;
  float u = min((x - HIGHLIGHT_KNEE) / (1.0 - HIGHLIGHT_KNEE), HIGHLIGHT_SPAN);
  float t = u * (1.0 + u / (HIGHLIGHT_SPAN * HIGHLIGHT_SPAN)) / (1.0 + u);
  return HIGHLIGHT_KNEE + (1.0 - HIGHLIGHT_KNEE) * t;
}

// 写真の色（sRGB、アルファを掛けた値）を、およそリニアな光にし、明るい所を広げる。色相は変えない
float4 lightAt(float2 q, float softness) {
  float4 c = sourceAt(q, softness);
  float a = max(c.a, 0.0001);
  float3 rgb = pow(clamp(c.rgb / a, 0.0, 1.0), float3(2.2));
  float y = dot(rgb, LUMA);
  float3 light = y > HIGHLIGHT_KNEE ? rgb * (expandY(y) / y) : rgb;
  return float4(light * c.a, c.a);
}

// 集めた光を、白へなだらかに収めてから、写真の色に戻す。白で切らないので、ぼけた明るい所が平らな白にならない
float4 toColor(float4 light) {
  float a = max(light.a, 0.0001);
  float3 rgb = light.rgb / a;
  float y = dot(rgb, LUMA);
  if (y > HIGHLIGHT_KNEE) rgb *= shoulderY(y) / y;
  rgb = pow(clamp(rgb, 0.0, 1.0), float3(1.0 / 2.2));
  return float4(rgb * light.a, light.a);
}

// 玉ぼけの中の明るさのむら（JS の bokehWeight と同じ）。rho はぼけの中心からの距離（半径に対する割合）。
// rim は、正で縁が明るく、負で縁がやわらか。ピントより手前（behind が0）では、むらが逆になる
float bokehWeight(float rho, float rim, float behind) {
  float s = behind > 0.5 ? rim : -rim;
  if (s > 0.0) return 1.0 + s * BOKEH_RIM_GAIN * smoothstep(BOKEH_RIM_FROM, 1.0, rho);
  return 1.0 + s * BOKEH_CENTER_FALLOFF * rho * rho;
}

float4 bokeh(float2 p, float coc) {
  float softness = smoothstep(softFrom * 0.5, softFrom, coc);
  // 点と点の間隔のおよそ。届くかどうかの境目を、この幅でなだらかにする
  float spacing = max(coc * 0.26 * sqrt(float(SAMPLES) / sampleCount), 1.0);
  // 口径食：画面の端ほど、玉ぼけを真ん中へ向かう向きに縮め、レモンの形（猫の目）にする
  float2 fromCenter = p - float2(frameCx, frameCy);
  float edge = clamp(length(fromCenter) / max(frameRadius, 1.0), 0.0, 1.0);
  float squeeze = catsEye * CATS_EYE_MAX * pow(edge, 1.5);
  float2 radial = length(fromCenter) > 0.5 ? normalize(fromCenter) : float2(0.0);
  float4 sum = lightAt(p, softness);
  float total = 1.0;
  for (int i = 0; i < SAMPLES; i++) {
    if (float(i) >= sampleCount) break;
    float t = (float(i) + 0.5) / sampleCount;
    float r = sqrt(t) * coc;
    float a = float(i) * GOLDEN_ANGLE;
    float2 o = float2(cos(a), sin(a)) * r;
    float2 q = p + o - radial * dot(o, radial) * squeeze;
    float dq = depthAt(q);
    float cq = cocAt(dq);
    float w = clamp((cq - r) / spacing + 1.0, 0.0, 1.0);
    // その点のぼけの円板の、どの辺りが自分に重なるかで、明るさのむらを付ける
    if (bokehRim != 0.0) w *= bokehWeight(clamp(r / max(cq, 1.0), 0.0, 1.0), bokehRim, dq < focusDepth ? 1.0 : 0.0);
    sum += lightAt(q, softness) * w;
    total += w;
  }
  return toColor(sum / total);
}

// 光のにじみ。soft（少しぼかした写真）の明るい所を、まわりの8方向から集めて、スクリーンで重ねる
float3 glowAt(float2 p) {
  float radius = softFrom * GLOW_RADIUS_PER_SOFT_FROM;
  float3 sum = float3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    float2 q = p + float2(cos(a), sin(a)) * radius;
    float3 c = float3(soft.eval(q).rgb);
    float luma = dot(c, LUMA);
    sum += c * smoothstep(HIGHLIGHT_FROM, 1.0, luma);
  }
  // 光は、少し暖かい色でにじませる
  return sum / 8.0 * float3(1.0, 0.93, 0.86);
}

// 格子点ごとの乱数（-0.5〜0.5）
float hash(float2 cell) {
  return fract(sin(dot(cell, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
}

// 格子点の乱数を、なめらかにつないだ乱数（-0.5〜0.5）。四角い粒にならない
float valueNoise(float2 x) {
  float2 i = floor(x);
  float2 f = fract(x);
  float2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + float2(1.0, 0.0));
  float c = hash(i + float2(0.0, 1.0));
  float d = hash(i + float2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

half4 main(float2 p) {
  half4 color = photo.eval(p);
  float coc = 0.0;
  if (hasDepth > 0.5) {
    coc = cocAt(depthAt(p));
    if (coc > 0.5) {
      color = half4(mix(float4(color), bokeh(p, coc), smoothstep(0.5, 1.5, coc)));
    }
  }
  // 途中の計算は float3 で通し、half との往復による丸め誤差の蓄積を避ける
  float alpha = float(color.a);
  float a = max(alpha, 0.0001);
  float3 rgb = float3(color.rgb) / a;

  // ぼけた所には、輪郭を立たせる効果をかけない
  float sharpZone = 1.0 - smoothstep(0.5, 1.5, coc);

  // 局所コントラスト：写真と、少しぼかした写真の明るさの差を強める。明るさだけに足すので、色の縁は出ない
  if (clarity > 0.0) {
    float4 s = float4(soft.eval(p));
    float3 base = s.rgb / max(s.a, 0.0001);
    float detail = dot(rgb, LUMA) - dot(base, LUMA);
    rgb = clamp(rgb + detail * clarity * CLARITY_GAIN * sharpZone, 0.0, 1.0);
  }
  // 微細なコントラスト：すぐ隣の画素との明るさの差を、上限を付けて足す。中間の明るさで強く、白と黒では弱い
  if (microContrast > 0.0 && sharpZone > 0.0) {
    float r = MICRO_CONTRAST_RADIUS;
    float around = 0.0;
    around += dot(float3(photo.eval(p + float2(r, r)).rgb), LUMA);
    around += dot(float3(photo.eval(p + float2(-r, r)).rgb), LUMA);
    around += dot(float3(photo.eval(p + float2(r, -r)).rgb), LUMA);
    around += dot(float3(photo.eval(p + float2(-r, -r)).rgb), LUMA);
    float y = dot(rgb, LUMA);
    float detail = clamp((y - around * 0.25) * MICRO_CONTRAST_GAIN, -MICRO_CONTRAST_LIMIT, MICRO_CONTRAST_LIMIT);
    float mid = 1.0 - abs(y * 2.0 - 1.0);
    rgb = clamp(rgb + detail * microContrast * sharpZone * (0.3 + 0.7 * mid), 0.0, 1.0);
  }
  // 光のにじみ：LUTを当てる前の光に足す
  if (glow > 0.0) {
    float3 g = glowAt(p) * glow * GLOW_GAIN;
    rgb = 1.0 - (1.0 - rgb) * (1.0 - clamp(g, 0.0, 1.0));
  }
  // 周辺減光：レンズで四隅の光が減るのと同じく、LUTを当てる前の光の量に掛ける。
  // 暗くする段数は、切り出した後の画面の真ん中からの距離 d に対し log2(1 + d²) で増える（四隅で1）。
  // 真ん中から少しずつ落ち、平らな所と暗い所の境目ができない
  if (vignette > 0.0) {
    float d = distance(p, float2(frameCx, frameCy)) / max(frameRadius, 1.0);
    float stops = vignette * VIGNETTE_STOPS * log2(1.0 + d * d);
    // sRGB の値は、光の量のおよそ 1/2.2 乗なので、光で 2^-stops は、値で 2^(-stops/2.2)
    rgb *= exp2(-stops / 2.2);
  }

  // LUT の効きが0のときは、不要なテクスチャ参照と補間誤差を避けてそのまま通す
  float3 graded = lutStrength > 0.0 ? mix(rgb, lookup(rgb), lutStrength) : rgb;

  // フィルムの粒子：なめらかにつないだ乱数を、細かい粒（多め）と大きい粒のかたまりの2つの大きさで重ねる。
  // 中間より少し暗い所（GRAIN_PEAK）で強く、黒と白に向かって弱く足す
  if (grain > 0.0) {
    float g = grainSize > 2.0 ? grainSize : 2.0;
    float n = valueNoise(p / (g * 0.5)) * 0.6 + valueNoise(p / g + 17.0) * 0.4;
    float luma = dot(graded, LUMA);
    float fromPeak = luma < GRAIN_PEAK ? (GRAIN_PEAK - luma) / GRAIN_PEAK : (luma - GRAIN_PEAK) / (1.0 - GRAIN_PEAK);
    float amount = grain * GRAIN_MAX * GRAIN_NORMALIZE * (1.0 - 0.6 * fromPeak);
    graded = clamp(graded + n * amount, 0.0, 1.0);
  }
  return half4(half3(graded * alpha), color.a);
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
  /** 四隅の暗さ。0〜1 */
  vignette: number;
  /** 局所コントラスト。0〜1 */
  clarity: number;
  /** 光のにじみ。0〜1 */
  glow: number;
  /** 粒子。0〜1 */
  grain: number;
  /** 口径食（四隅の玉ぼけを猫の目の形にする）。0〜1 */
  catsEye: number;
  /** 微細なコントラスト。0〜1 */
  microContrast: number;
  /** 玉ぼけの明るさのむら。-1（奥のぼけの縁がやわらか）〜1（奥のぼけの縁が明るい）。0 でむらのない円 */
  bokehRim: number;
  /** 切り出し。仕上がりの画面の真ん中と大きさを決める（周辺減光と口径食に使う） */
  crop: CropKind;
}

/** フィルターの効果のうち、シェーダーに渡す値。LookEffects と同じ名前の値を持つ */
export interface EffectValues {
  crop: CropKind;
  vignette: number;
  clarity: number;
  glow: number;
  grain: number;
  catsEye: number;
  microContrast: number;
  bokehRim: number;
}

/** フィルターの効果を、「フィルターの強さ」で弱めて、シェーダーの値にする。切り出しだけは弱めない */
export function effectUniforms(effects: EffectValues, strength: number): Pick<LookUniforms, keyof EffectValues> {
  return {
    crop: effects.crop,
    vignette: effects.vignette * strength,
    clarity: effects.clarity * strength,
    glow: effects.glow * strength,
    grain: effects.grain * strength,
    catsEye: effects.catsEye * strength,
    microContrast: effects.microContrast * strength,
    bokehRim: effects.bokehRim * strength,
  };
}

/** 写真の中の、切り出す四角（写真の画素） */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 切り出す四角。写真の向きに合わせて、長い辺 ÷ 短い辺が比になるように、真ん中から切る。
 * 比より細長い写真は長い辺を、そうでない写真は短い辺を、切り縮める
 */
export function cropRect(width: number, height: number, crop: CropKind): CropRect {
  const ratio = cropRatio(crop);
  if (ratio === null) return { x: 0, y: 0, width, height };
  const landscape = width >= height;
  const [long, short] = landscape ? [width, height] : [height, width];
  const cropShort = Math.min(short, Math.round(long / ratio));
  const cropLong = Math.min(long, Math.round(cropShort * ratio));
  const w = landscape ? cropLong : cropShort;
  const h = landscape ? cropShort : cropLong;
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

/** 写真ごとに決まる、シェーダーの値 */
export interface LookFrame {
  /** 写真の大きさ（画素） */
  width: number;
  height: number;
  /** 写真の長い辺（画素） */
  longSide: number;
  depthScale: DepthScale;
  /** ぼけを集める点の数。省くと MAX_SAMPLES */
  samples?: number;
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
  const rect = cropRect(frame.width, frame.height, u.crop);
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
    u.vignette,
    u.clarity,
    u.glow,
    u.grain,
    GRAIN_SIZE_RATIO * frame.longSide,
    rect.x + rect.width / 2,
    rect.y + rect.height / 2,
    Math.hypot(rect.width, rect.height) / 2,
    u.catsEye,
    u.microContrast,
    u.bokehRim,
    Math.min(MAX_SAMPLES, Math.max(1, frame.samples ?? MAX_SAMPLES)),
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

/** シェーダーの expandY と同じ計算。リニアな光の明るさを、白で 1 + HIGHLIGHT_GAIN まで広げる */
function expandY(y: number): number {
  if (y <= HIGHLIGHT_KNEE) return y;
  const t = Math.min((y - HIGHLIGHT_KNEE) / (1 - HIGHLIGHT_KNEE), 1);
  const w2 = HIGHLIGHT_SPAN * HIGHLIGHT_SPAN;
  const u = (Math.sqrt((1 - t) * (1 - t) + (4 * t) / w2) - (1 - t)) * w2 * 0.5;
  return HIGHLIGHT_KNEE + (1 - HIGHLIGHT_KNEE) * u;
}

/** シェーダーの shoulderY と同じ計算。expandY のちょうど逆 */
function shoulderY(x: number): number {
  if (x <= HIGHLIGHT_KNEE) return x;
  const u = Math.min((x - HIGHLIGHT_KNEE) / (1 - HIGHLIGHT_KNEE), HIGHLIGHT_SPAN);
  const t = (u * (1 + u / (HIGHLIGHT_SPAN * HIGHLIGHT_SPAN))) / (1 + u);
  return HIGHLIGHT_KNEE + (1 - HIGHLIGHT_KNEE) * t;
}

type Rgb = [number, number, number];
const luma = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * シェーダーの lightAt と同じ計算（アルファは 1 とする）。sRGB の色（0〜1）を、明るい所を広げたリニアな光にする。
 * 端末の外で確かめるために、JSでも同じ式を持つ。式を変えたら lookShaderSource も直す。
 */
export function highlightBoost(rgb: Rgb): Rgb {
  const lin = rgb.map((v) => Math.pow(Math.min(Math.max(v, 0), 1), 2.2)) as Rgb;
  const y = luma(lin);
  return y > HIGHLIGHT_KNEE ? (lin.map((v) => (v * expandY(y)) / y) as Rgb) : lin;
}

/** シェーダーの toColor と同じ計算（アルファは 1 とする）。集めた光を、白へなだらかに収めて sRGB の色に戻す */
export function highlightToColor(light: Rgb): Rgb {
  const y = luma(light);
  const k = y > HIGHLIGHT_KNEE ? shoulderY(y) / y : 1;
  return light.map((v) => Math.pow(Math.min(Math.max(v * k, 0), 1), 1 / 2.2)) as Rgb;
}

/** シェーダーの bokehWeight と同じ計算。behind は、その点がピントより奥か */
export function bokehWeight(rho: number, rim: number, behind: boolean): number {
  const s = behind ? rim : -rim;
  if (s > 0) {
    const t = Math.min(1, Math.max(0, (rho - BOKEH_RIM_FROM) / (1 - BOKEH_RIM_FROM)));
    return 1 + s * BOKEH_RIM_GAIN * t * t * (3 - 2 * t);
  }
  return 1 + s * BOKEH_CENTER_FALLOFF * rho * rho;
}
