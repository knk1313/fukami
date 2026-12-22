import { applyLook, buildLut, buildLutCached, lookPresets, neutralLook } from "../src/lut";
import { sampleLut } from "../src/lut/sample";

const samples: [number, number, number][] = [
  [0, 0, 0],
  [1, 1, 1],
  [0.5, 0.5, 0.5],
  [0.9, 0.2, 0.1],
  [0.1, 0.6, 0.8],
  [0.33, 0.47, 0.12],
];

describe("applyLook", () => {
  it("調整が0なら、色を変えない", () => {
    for (const c of samples) {
      const out = applyLook(neutralLook, c);
      out.forEach((v, i) => expect(v).toBeCloseTo(c[i], 6));
    }
  });

  it("彩度-1で、灰色になる", () => {
    const [r, g, b] = applyLook({ ...neutralLook, saturation: -1 }, [0.9, 0.2, 0.1]);
    expect(r).toBeCloseTo(g, 6);
    expect(g).toBeCloseTo(b, 6);
  });

  it("露出+1で明るくなり、-1で暗くなる", () => {
    const mid: [number, number, number] = [0.4, 0.4, 0.4];
    expect(applyLook({ ...neutralLook, exposure: 1 }, mid)[0]).toBeGreaterThan(0.4);
    expect(applyLook({ ...neutralLook, exposure: -1 }, mid)[0]).toBeLessThan(0.4);
  });

  it("色温度を上げると、赤が増えて青が減る", () => {
    const [r, , b] = applyLook({ ...neutralLook, temperature: 1 }, [0.5, 0.5, 0.5]);
    expect(r).toBeGreaterThan(b);
  });

  it("フェードで、黒が持ち上がる", () => {
    const [r] = applyLook({ ...neutralLook, fade: 1 }, [0, 0, 0]);
    expect(r).toBeCloseTo(0.12, 6);
  });

  it("ハイライトのなだらかな飛びは、明るい所ほど強く抑え、暗い所は変えない", () => {
    const p = { ...neutralLook, shoulder: 1 };
    expect(applyLook(p, [0.3, 0.3, 0.3])[0]).toBeCloseTo(0.3, 6);
    const high = applyLook(p, [0.9, 0.9, 0.9])[0];
    const white = applyLook(p, [1, 1, 1])[0];
    expect(high).toBeLessThan(0.9);
    expect(white).toBeLessThan(1);
    // 明るい所ほど、下がる幅が大きい
    expect(1 - white).toBeGreaterThan(0.9 - high);
  });

  it("暗部の持ち上げは、黒を明るくし、明るい所ほど効きが弱い", () => {
    const p = { ...neutralLook, shadowLift: 1 };
    const black = applyLook(p, [0, 0, 0])[0];
    const mid = applyLook(p, [0.5, 0.5, 0.5])[0];
    expect(black).toBeGreaterThan(0.05);
    expect(mid - 0.5).toBeGreaterThan(0);
    expect(mid - 0.5).toBeLessThan(black);
    expect(applyLook(p, [1, 1, 1])[0]).toBeCloseTo(1, 6);
  });

  it("どの写りでも、出力は0〜1に収まる", () => {
    for (const preset of lookPresets) {
      for (const c of samples) {
        for (const v of applyLook(preset.params, c)) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe("buildLut と sampleLut", () => {
  it("何もしないLUTは、格子の間でも色を変えない", () => {
    const lut = buildLut(neutralLook, 17);
    for (const c of samples) {
      const out = sampleLut(lut, c);
      out.forEach((v, i) => expect(v).toBeCloseTo(c[i], 5));
    }
  });

  it("格子点では、applyLook と同じ色を返す", () => {
    const params = lookPresets.find((p) => p.id === "leica-m6")!.params;
    const lut = buildLut(params, 5);
    const c: [number, number, number] = [0.25, 0.75, 0.5];
    const expected = applyLook(params, c);
    sampleLut(lut, c).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 5));
  });

  it("格子の間では、applyLook に近い色を返す", () => {
    const params = lookPresets.find((p) => p.id === "leica-m6")!.params;
    const lut = buildLut(params, 33);
    for (const c of samples) {
      const expected = applyLook(params, c);
      sampleLut(lut, c).forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(0.01));
    }
  });
});

describe("buildLutCached", () => {
  it("同じ写りの、粗いLUTと細かいLUTを、両方覚えておく", () => {
    const params = { ...neutralLook, contrast: 0.2 };
    const fine = buildLutCached(params, 9);
    const coarse = buildLutCached(params, 5);
    expect(coarse.size).toBe(5);
    expect(buildLutCached(params, 9)).toBe(fine);
    expect(buildLutCached(params, 5)).toBe(coarse);
  });
});
