import {
  lookShaderSource,
  lookUniforms,
  rawHighlightExpand,
  rawHighlightToColor,
  type LookFrame,
  type LookUniforms,
} from "../src/render/lookShader";

type Rgb = [number, number, number];

const range = { knee: 0.6, headroom: 3 };

const uniforms: LookUniforms = {
  lutSize: 33,
  lutStrength: 1,
  hasDepth: true,
  focusDepth: 0.5,
  focusRange: 0.1,
  blurAmount: 0.5,
  vignette: 0,
  clarity: 0,
  glow: 0,
  grain: 0,
  catsEye: 0,
  microContrast: 0,
  bokehRim: 0,
  crop: null,
};
const frame: LookFrame = { width: 4000, height: 3000, longSide: 4000, depthScale: { scale: 1, offset: 0 } };

/** sRGB の色を、光の量にする */
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

describe("RAWのハイライトの範囲（rawHighlightExpand と rawHighlightToColor）", () => {
  it("戻してから収めると、knee の上下をまたぐ色が元に戻る", () => {
    const colors: Rgb[] = [[0, 0, 0], [0.02, 0.5, 0.3], [0.79, 0.4, 0.2], [0.81, 0.8, 0.7], [0.95, 0.6, 0.1], [1, 1, 1]];
    for (const c of colors) {
      rawHighlightToColor(rawHighlightExpand(c, range), range).forEach((v, i) => expect(Math.abs(v - c[i])).toBeLessThan(1e-6));
    }
  });

  it("白を戻すと、一番大きい値が headroom になる", () => {
    expect(Math.max(...rawHighlightExpand([1, 1, 1], range))).toBeCloseTo(range.headroom, 6);
  });

  it("knee 以下の色は、戻しても光の量が変わらない", () => {
    const c: Rgb = [0.7, 0.5, 0.02];
    rawHighlightExpand(c, range).forEach((v, i) => expect(v).toBeCloseTo(toLinear(c[i]), 10));
  });
});

describe("lookUniforms のハイライトの範囲", () => {
  it("範囲がなければ最後の2つは 1, 1、あればその値になる", () => {
    expect(lookUniforms(uniforms, frame).slice(-2)).toEqual([1, 1]);
    expect(lookUniforms(uniforms, { ...frame, highlight: null }).slice(-2)).toEqual([1, 1]);
    expect(lookUniforms(uniforms, { ...frame, highlight: range }).slice(-2)).toEqual([0.6, 3]);
    expect(lookUniforms(uniforms, { ...frame, highlight: { knee: 2, headroom: 100 } }).slice(-2)).toEqual([0.99, 16]);
  });

  it("uniform の数が、シェーダーの宣言の数と合う", () => {
    const declared = lookShaderSource.match(/^uniform float \w+;/gm) ?? [];
    expect(lookUniforms(uniforms, frame)).toHaveLength(declared.length);
  });
});
