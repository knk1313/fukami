import { applyLook, lookPresets, neutralColorBands, neutralLook, toneCurve, type LookParams } from "../src/lut";

type C = [number, number, number];

const spread = (c: readonly number[]) => Math.max(...c) - Math.min(...c);
const rangefinder = lookPresets.find((p) => p.id === "rangefinder")!;

describe("toneCurve（S字の階調）", () => {
  it("0と1は動かさず、途中で値が逆に進まない", () => {
    for (const amount of [0.3, 1]) {
      expect(toneCurve(0, amount)).toBeCloseTo(0, 9);
      expect(toneCurve(1, amount)).toBeCloseTo(1, 9);
      let prev = -1;
      for (let i = 0; i <= 100; i++) {
        const y = toneCurve(i / 100, amount);
        expect(y).toBeGreaterThanOrEqual(prev);
        prev = y;
      }
    }
  });

  it("支点の前後で、暗い所はより暗く、明るい所はより明るくなる", () => {
    expect(toneCurve(0.35, 1)).toBeLessThan(0.35);
    expect(toneCurve(0.85, 1)).toBeGreaterThan(0.85);
  });

  it("強さ0では変えない", () => {
    expect(toneCurve(0.42, 0)).toBe(0.42);
  });
});

describe("tone（LUTの中のS字）", () => {
  const p: LookParams = { ...neutralLook, tone: 1 };

  it("灰色は灰色のまま、黒と白は動かない", () => {
    for (const v of [0, 0.2, 0.5, 0.8, 1]) {
      const [r, g, b] = applyLook(p, [v, v, v]);
      expect(Math.abs(r - g)).toBeLessThan(2e-3);
      expect(Math.abs(g - b)).toBeLessThan(2e-3);
    }
    expect(applyLook(p, [0, 0, 0])[0]).toBeCloseTo(0, 3);
    expect(applyLook(p, [1, 1, 1])[0]).toBeCloseTo(1, 3);
  });

  it("中間の明暗の差が広がる", () => {
    const dark = applyLook(p, [0.3, 0.3, 0.3])[0];
    const light = applyLook(p, [0.7, 0.7, 0.7])[0];
    expect(light - dark).toBeGreaterThan(0.4);
  });

  it("色の並び（どの色が一番強いか）は変わらない", () => {
    const [r, g, b] = applyLook(p, [0.6, 0.4, 0.3]);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });
});

describe("rolloff（ハイライトのロールオフ）", () => {
  const p: LookParams = { ...neutralLook, rolloff: 1 };

  it("暗い所と中間は変えない", () => {
    const c: C = [0.5, 0.3, 0.2];
    applyLook(p, c).forEach((v, i) => expect(v).toBeCloseTo(c[i], 6));
  });

  it("白に近い鮮やかな色は、色の並びを保ったまま淡くなる", () => {
    const sunset: C = [1, 0.85, 0.3];
    const out = applyLook(p, sunset);
    expect(spread(out)).toBeLessThan(spread(sunset));
    expect(out[0]).toBeGreaterThan(out[1]);
    expect(out[1]).toBeGreaterThan(out[2]);
  });

  it("真っ白は、少しだけ下がる", () => {
    const white = applyLook(p, [1, 1, 1])[0];
    expect(white).toBeLessThan(1);
    expect(white).toBeGreaterThan(0.95);
  });
});

describe("colorBands（色相の帯ごとの色づくり）", () => {
  const strong = { hue: 20, sat: 1, light: 1 };

  it("灰色は、どの帯を動かしても変わらない", () => {
    const p: LookParams = {
      ...neutralLook,
      colorBands: { red: strong, orange: strong, yellow: strong, green: strong, aqua: strong, blue: strong, magenta: strong },
    };
    for (const v of [0.1, 0.5, 0.9]) {
      applyLook(p, [v, v, v]).forEach((x) => expect(x).toBeCloseTo(v, 3));
    }
  });

  it("緑の帯だけを動かしても、青は変わらない", () => {
    const p: LookParams = { ...neutralLook, colorBands: { ...neutralColorBands, green: strong } };
    const blue: C = [0.1, 0.2, 0.9];
    applyLook(p, blue).forEach((v, i) => expect(v).toBeCloseTo(blue[i], 3));
  });

  it("赤の鮮やかさを上げると、赤が鮮やかになる", () => {
    const p: LookParams = { ...neutralLook, colorBands: { ...neutralColorBands, red: { hue: 0, sat: 0.5, light: 0 } } };
    const red: C = [0.7, 0.3, 0.3];
    expect(spread(applyLook(p, red))).toBeGreaterThan(spread(red));
  });

  it("出力は、色相をずらさずに0〜1に収める", () => {
    const p: LookParams = { ...neutralLook, colorBands: { ...neutralColorBands, red: { hue: 0, sat: 1, light: 1 } } };
    const out = applyLook(p, [1, 0.1, 0.1]);
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(out[0]).toBeGreaterThan(out[1]);
  });
});

describe("Rangefinder の色づくり", () => {
  it("暗い灰色はより暗く、明るい灰色はより明るい（中間のコントラスト）", () => {
    expect(applyLook(rangefinder.params, [0.25, 0.25, 0.25])[1]).toBeLessThan(0.25);
    expect(applyLook(rangefinder.params, [0.75, 0.75, 0.75])[1]).toBeGreaterThan(0.75);
  });

  it("草木の黄緑は、落ち着く（鮮やかさが下がる）", () => {
    const foliage: C = [0.4, 0.6, 0.2];
    expect(spread(applyLook(rangefinder.params, foliage))).toBeLessThan(spread(foliage));
  });

  it("肌の色は、色の並びを保つ", () => {
    const [r, g, b] = applyLook(rangefinder.params, [0.85, 0.65, 0.55]);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it("灰色の階段は、どの写りでも明るさの順が逆にならない", () => {
    for (const preset of lookPresets) {
      let prev = -1;
      for (let i = 0; i <= 32; i++) {
        const v = i / 32;
        const y = applyLook(preset.params, [v, v, v])[1];
        expect(y).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = y;
      }
    }
  });
});
