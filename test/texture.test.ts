import { buildLut, lookPresets, lutToTexture, MAX_TEXTURE_LUT_SIZE, neutralLook, parseCube, sampleLut, type LutTexture } from "../src/lut";
import {
  BOKEH_CENTER_FALLOFF,
  BOKEH_RIM_GAIN,
  bokehWeight,
  cocRadius,
  cropRect,
  depthScaleFor,
  depthUnit,
  effectUniforms,
  GRAIN_SIZE_RATIO,
  HIGHLIGHT_GAIN,
  highlightBoost,
  highlightToColor,
  lookUniforms,
  MAX_COC_RATIO,
  MAX_SAMPLES,
  RAW_DEPTH_SCALE,
} from "../src/render/lookShader";

/** GPUの線形補間（画素の中心が整数+0.5）をまねて、LUTの画像を読む */
function bilinear(tex: LutTexture, x: number, y: number): [number, number, number] {
  const fx = x - 0.5;
  const fy = y - 0.5;
  const x0 = Math.max(0, Math.floor(fx));
  const y0 = Math.max(0, Math.floor(fy));
  const x1 = Math.min(tex.width - 1, x0 + 1);
  const y1 = Math.min(tex.height - 1, y0 + 1);
  const tx = Math.min(Math.max(fx - x0, 0), 1);
  const ty = Math.min(Math.max(fy - y0, 0), 1);
  const px = (xx: number, yy: number, c: number) => tex.pixels[(yy * tex.width + xx) * 4 + c] / 255;
  return [0, 1, 2].map((c) => {
    const a = px(x0, y0, c) * (1 - tx) + px(x1, y0, c) * tx;
    const b = px(x0, y1, c) * (1 - tx) + px(x1, y1, c) * tx;
    return a * (1 - ty) + b * ty;
  }) as [number, number, number];
}

/** lookShaderSource の lookup() と同じ手順 */
function shaderLookup(tex: LutTexture, [r, g, b]: [number, number, number]): [number, number, number] {
  const n = tex.size - 1;
  const bb = b * n;
  const b0 = Math.floor(bb);
  const b1 = Math.min(b0 + 1, n);
  const t = bb - b0;
  const x = r * n + 0.5;
  const y = g * n + 0.5;
  const s0 = bilinear(tex, b0 * tex.size + x, y);
  const s1 = bilinear(tex, b1 * tex.size + x, y);
  return [0, 1, 2].map((i) => s0[i] * (1 - t) + s1[i] * t) as [number, number, number];
}

describe("lutToTexture", () => {
  it("格子点 (r, g, b) を、画素 (b*size + r, g) に置く", () => {
    const lut = buildLut(neutralLook, 4);
    const tex = lutToTexture(lut);
    expect(tex.width).toBe(16);
    expect(tex.height).toBe(4);
    // r=1, g=2, b=3 → 画素 (3*4+1, 2)
    const i = (2 * tex.width + 3 * 4 + 1) * 4;
    expect(Array.from(tex.pixels.slice(i, i + 4))).toEqual([85, 170, 255, 255]);
  });

  it("細かすぎるLUTは、GPUで読める大きさに読み直す", () => {
    const lut = buildLut(lookPresets[0].params, 80);
    const tex = lutToTexture(lut);
    expect(tex.size).toBe(MAX_TEXTURE_LUT_SIZE);
    expect(tex.width).toBe(MAX_TEXTURE_LUT_SIZE * MAX_TEXTURE_LUT_SIZE);
    const c: [number, number, number] = [0.3, 0.6, 0.2];
    const expected = sampleLut(lut, c);
    shaderLookup(tex, c).forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(2 / 255));
  });

  it("DOMAIN が0〜1以外のLUTは、受け付けない", () => {
    const lut = parseCube("LUT_3D_SIZE 2\nDOMAIN_MAX 2 2 2\n" + "0 0 0\n".repeat(8));
    expect(() => lutToTexture(lut)).toThrow();
  });

  it("シェーダーと同じ読み方で、sampleLut とほぼ同じ色になる", () => {
    const colors: [number, number, number][] = [
      [0.1, 0.2, 0.3],
      [0.9, 0.5, 0.05],
      [0.47, 0.81, 0.66],
      [1, 1, 1],
      [0, 0, 0],
    ];
    for (const preset of lookPresets) {
      const lut = buildLut(preset.params, 33);
      const tex = lutToTexture(lut);
      for (const c of colors) {
        const expected = sampleLut(lut, c);
        // 8ビットに丸める分の誤差（1/255 ほど）は許す
        shaderLookup(tex, c).forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(2 / 255));
      }
    }
  });
});

describe("lookShader", () => {
  const frame = { width: 4000, height: 3000, longSide: 4000, depthScale: { scale: 0.9, offset: 0.05 } };
  const effectsOff = { vignette: 0, clarity: 0, glow: 0, grain: 0, catsEye: 0, microContrast: 0, bokehRim: 0, crop: null } as const;

  it("uniform を宣言の順に並べる", () => {
    const values = lookUniforms(
      { lutSize: 33, lutStrength: 0.5, hasDepth: true, focusDepth: 0.7, focusRange: 0.1, blurAmount: 0.5, ...effectsOff },
      frame,
    );
    // 錯乱円の上限は 0.5 × 0.03 × 4000 = 60px、視差の差 0.5 で上限に届く
    expect(values.slice(0, 5)).toEqual([33, 0.5, 1, 0.7, 0.1]);
    expect(values[5]).toBeCloseTo(120, 6);
    expect(values[6]).toBeCloseTo(60, 6);
    expect(values[7]).toBeGreaterThan(0);
    expect(values.slice(8, 10)).toEqual([0.9, 0.05]);
    // 効果を切ると、効果の値は0。粒の大きさと、画面の真ん中と大きさ（周辺減光に使う）は、写真から決まる
    expect(values.slice(10, 14)).toEqual([0, 0, 0, 0]);
    expect(values[14]).toBeCloseTo(4000 * GRAIN_SIZE_RATIO, 6);
    expect(values.slice(15, 18)).toEqual([2000, 1500, 2500]);
    expect(values.slice(18)).toEqual([0, 0, 0, MAX_SAMPLES, 1, 1]);
    expect(values).toHaveLength(24);
  });

  it("3:2の切り出しでは、写真の向きに合わせて、真ん中から切る", () => {
    expect(cropRect(4032, 3024, "3:2")).toEqual({ x: 0, y: 168, width: 4032, height: 2688 });
    expect(cropRect(3024, 4032, "3:2")).toEqual({ x: 168, y: 0, width: 2688, height: 4032 });
    // 3:2より細長い写真は、長い辺を切り縮める
    expect(cropRect(4000, 1000, "3:2")).toEqual({ x: 1250, y: 0, width: 1500, height: 1000 });
  });

  it("正方形の切り出しでは、短い辺に合わせて真ん中から切る", () => {
    expect(cropRect(4000, 3000, "square")).toEqual({ x: 500, y: 0, width: 3000, height: 3000 });
    expect(cropRect(3000, 4000, "square")).toEqual({ x: 0, y: 500, width: 3000, height: 3000 });
    expect(cropRect(4000, 3000, null)).toEqual({ x: 0, y: 0, width: 4000, height: 3000 });
  });

  it("切り出すと、周辺減光の真ん中と半径は、切り出した四角のものになる", () => {
    const values = lookUniforms(
      { lutSize: 33, lutStrength: 1, hasDepth: false, focusDepth: 0, focusRange: 0, blurAmount: 0, ...effectsOff, vignette: 1, crop: "square" },
      frame,
    );
    expect(values[10]).toBe(1);
    expect(values.slice(15, 18)).toEqual([2000, 1500, Math.hypot(3000, 3000) / 2]);
  });

  it("ピントの幅の中はぼかさず、離れるほど連続して大きくぼかす", () => {
    const u = { focusDepth: 0.6, focusRange: 0.1, blurAmount: 0.8 };
    expect(cocRadius(0.6, u, 4000)).toBe(0);
    expect(cocRadius(0.52, u, 4000)).toBe(0);
    // ピントの幅を越えると、視差の差に比例して大きくなる（段がない）
    const a = cocRadius(0.45, u, 4000);
    const b = cocRadius(0.4, u, 4000);
    const c = cocRadius(0.35, u, 4000);
    expect(a).toBeGreaterThan(0);
    expect(b - a).toBeCloseTo(c - b, 6);
    // 手前と奥で、同じ差なら同じ大きさ
    expect(cocRadius(0.75, u, 4000)).toBeCloseTo(cocRadius(0.45, u, 4000), 6);
    // 上限で止まる
    expect(cocRadius(-2, u, 4000)).toBeCloseTo(0.8 * MAX_COC_RATIO * 4000, 6);
  });

  it("ぼけの大きさは、写真の長い辺とぼけの強さに比例する", () => {
    const u = { focusDepth: 0.6, focusRange: 0.1, blurAmount: 0.8 };
    expect(cocRadius(0.2, u, 8000)).toBeCloseTo(cocRadius(0.2, u, 4000) * 2, 6);
    expect(cocRadius(0.2, { ...u, blurAmount: 0.4 }, 4000)).toBeCloseTo(cocRadius(0.2, u, 4000) / 2, 6);
    expect(cocRadius(0.2, { ...u, blurAmount: 0 }, 4000)).toBe(0);
  });
});

describe("depthScaleFor", () => {
  it("前後の順だけの深度や、範囲が無い深度は、画像の値をそのまま使う", () => {
    expect(depthScaleFor(null)).toEqual(RAW_DEPTH_SCALE);
    expect(depthScaleFor({ accuracy: "relative", min: 0.1, max: 2 })).toEqual(RAW_DEPTH_SCALE);
    expect(depthScaleFor({ accuracy: "absolute" })).toEqual(RAW_DEPTH_SCALE);
    expect(depthScaleFor({ accuracy: "absolute", min: 1, max: 1 })).toEqual(RAW_DEPTH_SCALE);
  });

  it("距離が分かる深度は、視差に戻すので、写真ごとの範囲が違っても同じ距離は同じ値になる", () => {
    // 1m（視差 1/m = 1）を、範囲の違う2枚の写真で読む
    const near = depthScaleFor({ accuracy: "absolute", min: 0.5, max: 3 });
    const far = depthScaleFor({ accuracy: "absolute", min: 0.1, max: 1.5 });
    const inNear = (1 - 0.5) / (3 - 0.5);
    const inFar = (1 - 0.1) / (1.5 - 0.1);
    expect(depthUnit(inNear, near)).toBeCloseTo(depthUnit(inFar, far), 6);
    // 0.5m（視差 2/m）が 1 に当たる
    expect(depthUnit(1, depthScaleFor({ accuracy: "absolute", min: 0, max: 2 }))).toBeCloseTo(1, 6);
  });
});

describe("玉ぼけの明るさ（highlightBoost と highlightToColor）", () => {
  it("暗い所と中間の色は、リニアにするだけで持ち上げない", () => {
    const [r] = highlightBoost([0.5, 0.5, 0.5]);
    expect(r).toBeCloseTo(Math.pow(0.5, 2.2), 6);
  });

  it("真っ白は 1 + HIGHLIGHT_GAIN 倍の光になる", () => {
    for (const v of highlightBoost([1, 1, 1])) expect(v).toBeCloseTo(1 + HIGHLIGHT_GAIN, 6);
  });

  it("明るいほど、なめらかに強く持ち上げる", () => {
    const gains = [0.8, 0.85, 0.9, 0.95, 1].map((v) => highlightBoost([v, v, v])[0] / Math.pow(v, 2.2));
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeGreaterThan(gains[i - 1]);
    expect(gains[0]).toBeCloseTo(1, 6);
  });

  it("平らな所は、広げて戻すと元の色になる（ぼかした明るい空が白っぽくならない）", () => {
    for (const c of [[0.5, 0.4, 0.3], [0.95, 0.88, 0.75], [0.9, 0.9, 0.9], [1, 1, 1]] as [number, number, number][]) {
      const back = highlightToColor(highlightBoost(c));
      c.forEach((v, i) => expect(back[i]).toBeCloseTo(v, 4));
    }
  });

  it("白と暗い所が半分ずつ混ざっても、白で切らずに白の手前に収める", () => {
    const white = highlightBoost([1, 1, 1]);
    const dark = highlightBoost([0.1, 0.1, 0.1]);
    const [r] = highlightToColor(white.map((v, i) => (v + dark[i]) / 2) as [number, number, number]);
    expect(r).toBeGreaterThan(0.9);
    expect(r).toBeLessThan(0.99);
  });
});

describe("effectUniforms", () => {
  it("フィルターの強さで、切り出し以外の効果をまとめて弱める", () => {
    const effects = { crop: "3:2" as const, vignette: 0.4, clarity: 0.2, glow: 0.5, grain: 0.3, catsEye: 0.6, microContrast: 0.5, bokehRim: -0.4 };
    const half = effectUniforms(effects, 0.5);
    expect(half).toEqual({ crop: "3:2", vignette: 0.2, clarity: 0.1, glow: 0.25, grain: 0.15, catsEye: 0.3, microContrast: 0.25, bokehRim: -0.2 });
    expect(effectUniforms(effects, 0).crop).toBe("3:2");
  });

  it("口径食、微細なコントラスト、玉ぼけのむら、集める点の数を、uniform の最後に並べる", () => {
    const values = lookUniforms(
      {
        lutSize: 33,
        lutStrength: 1,
        hasDepth: true,
        focusDepth: 0.5,
        focusRange: 0.1,
        blurAmount: 0.4,
        ...effectUniforms({ crop: null, vignette: 0, clarity: 0, glow: 0, grain: 0, catsEye: 0.7, microContrast: 0.5, bokehRim: 0.6 }, 1),
      },
      { width: 4000, height: 3000, longSide: 4000, depthScale: { scale: 1, offset: 0 } },
    );
    expect(values.slice(18)).toEqual([0.7, 0.5, 0.6, MAX_SAMPLES, 1, 1]);
  });
});

describe("bokehWeight", () => {
  it("0 なら、むらのない円", () => {
    for (const rho of [0, 0.5, 1]) {
      expect(bokehWeight(rho, 0, true)).toBe(1);
      expect(bokehWeight(rho, 0, false)).toBe(1);
    }
  });

  it("Sonnar 型（負）：奥のぼけは縁がやわらかく、手前のぼけは縁が明るい", () => {
    expect(bokehWeight(1, -0.5, true)).toBeCloseTo(1 - 0.5 * BOKEH_CENTER_FALLOFF, 6);
    expect(bokehWeight(0, -0.5, true)).toBe(1);
    expect(bokehWeight(1, -0.5, false)).toBeCloseTo(1 + 0.5 * BOKEH_RIM_GAIN, 6);
    expect(bokehWeight(0.5, -0.5, false)).toBe(1);
  });

  it("バブルボケ（正）：奥のぼけは縁が明るく、手前のぼけは縁がやわらか", () => {
    expect(bokehWeight(1, 0.6, true)).toBeCloseTo(1 + 0.6 * BOKEH_RIM_GAIN, 6);
    expect(bokehWeight(1, 0.6, false)).toBeCloseTo(1 - 0.6 * BOKEH_CENTER_FALLOFF, 6);
  });

  it("重みは負にならない", () => {
    expect(bokehWeight(1, -1, true)).toBeGreaterThan(0);
  });
});
