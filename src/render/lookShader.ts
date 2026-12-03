/**
 * 写真に「深度のぼけ」と「LUT」を当てるシェーダー（SkSL）。
 *
 * 子のシェーダーは、すべて写真の画素の座標で読む（描く側が、写真の大きさの四角に描く）。
 * - photo：元の写真
 * - blurred：写真をぼかしたもの
 * - depth：深度の画像。白いほど近い。写真と同じ向き・同じ縦横比で、写真の大きさに引き伸ばして渡す
 * - lut：LUTの画像（src/lut/texture.ts の並び）。こちらだけは、LUTの画像の画素の座標で読む
 *
 * uniform の並びを変えたら、lookUniforms も合わせて直す。
 */
export const lookShaderSource = `
uniform shader photo;
uniform shader blurred;
uniform shader depth;
uniform shader lut;

uniform float lutSize;
uniform float lutStrength;
uniform float hasDepth;
uniform float focusDepth;
uniform float focusRange;
uniform float blurAmount;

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

half4 main(float2 p) {
  half4 color = photo.eval(p);
  if (hasDepth > 0.5) {
    float d = float(depth.eval(p).r);
    float k = smoothstep(focusRange, focusRange + 0.2, abs(d - focusDepth)) * blurAmount;
    color = mix(color, blurred.eval(p), half(k));
  }
  half a = max(color.a, 0.0001);
  half3 rgb = color.rgb / a;
  half3 graded = mix(rgb, lookup(rgb), half(lutStrength));
  return half4(graded * color.a, color.a);
}
`;

export interface LookUniforms {
  /** LUTの格子の数 */
  lutSize: number;
  /** LUTの効き。0（当てない）〜1 */
  lutStrength: number;
  /** 深度を使うか */
  hasDepth: boolean;
  /** ピントを合わせる深度。0（遠い）〜1（近い） */
  focusDepth: number;
  /** ピントの合う幅。focusDepth からこの差までは、ぼかさない */
  focusRange: number;
  /** ぼけの強さ。0〜1 */
  blurAmount: number;
}

/** シェーダーの uniform を、宣言の順に並べる */
export function lookUniforms(u: LookUniforms): number[] {
  return [u.lutSize, u.lutStrength, u.hasDepth ? 1 : 0, u.focusDepth, u.focusRange, u.blurAmount];
}

/**
 * シェーダーの深度のぼけと同じ計算。ぼけの量（0〜1）を返す。
 * 端末の外で確かめるために、JSでも同じ式を持つ。式を変えたら lookShaderSource も直す。
 */
export function blurWeight(depthValue: number, u: Pick<LookUniforms, "focusDepth" | "focusRange" | "blurAmount">): number {
  const edge0 = u.focusRange;
  const edge1 = u.focusRange + 0.2;
  const x = Math.abs(depthValue - u.focusDepth);
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t) * u.blurAmount;
}
