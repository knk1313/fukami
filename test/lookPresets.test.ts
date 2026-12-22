import { applyLook, lookPresets } from "../src/lut";

describe("lookPresets", () => {
  it("名前を短い英語にそろえ、Film と Classic と Mono を用意する", () => {
    expect(lookPresets.map((p) => p.name)).toEqual(["Film", "Classic", "Mono"]);
  });

  it("名前を変えても、引き継ぎに使う id は変えない", () => {
    expect(lookPresets.map((p) => p.id)).toEqual(["leica-m6", "rangefinder", "rangefinder-mono"]);
  });

  it("id は重ならない", () => {
    expect(new Set(lookPresets.map((p) => p.id)).size).toBe(lookPresets.length);
  });

  it("どの写りも切り出さず、撮った 4:3 のまま仕上げる", () => {
    for (const preset of lookPresets) expect(preset.effects.crop).toBeNull();
  });

  it("Film（Kodak Portra 400 が目安）の特徴：少し低いコントラスト、暗部の持ち上げ、なだらかな白、粒子", () => {
    const [film] = lookPresets;
    expect(film.params.contrast).toBeLessThan(0);
    expect(film.params.shadowLift).toBeGreaterThan(0);
    expect(film.params.rolloff).toBeGreaterThan(0);
    expect(film.effects.grain).toBeGreaterThan(0);
    // 粒子は、見えるが目立ちすぎない強さ
    expect(film.effects.grain).toBeLessThanOrEqual(0.5);
  });

  it("Film は黒を締めたまま暗部を持ち上げる（白っぽく眠くしない）", () => {
    const [film] = lookPresets;
    const black = applyLook(film.params, [0, 0, 0]);
    const shadow = applyLook(film.params, [0.1, 0.1, 0.1]);
    // 黒は sRGB で 0.08 未満（前の Leica M6 は 0.14 で、白っぽく見えた）
    expect(Math.max(...black)).toBeLessThan(0.08);
    // 暗部は少しだけ持ち上がる
    expect(shadow[1]).toBeGreaterThan(0.1);
    // 中間の灰色は、ほとんど動かさない
    const mid = applyLook(film.params, [0.46, 0.46, 0.46]);
    expect(Math.abs(mid[1] - 0.46)).toBeLessThan(0.03);
  });
});

describe("Classic の効果", () => {
  const rf = lookPresets.find((p) => p.id === "rangefinder")!;

  it("明るいレンズの開放らしく、周辺減光と口径食があり、細部をくっきりさせ、粒子はない", () => {
    expect(rf.effects.vignette).toBeGreaterThan(0);
    expect(rf.effects.catsEye).toBeGreaterThan(0);
    expect(rf.effects.microContrast).toBeGreaterThan(0);
    expect(rf.effects.grain).toBe(0);
  });
});

describe("ぼかしの強さの最初の値", () => {
  it("強すぎない値にし、明るいレンズを元にした Classic を、ほかより少し強くする", () => {
    expect(lookPresets.map((p) => [p.name, p.blurAmount])).toEqual([
      ["Film", 0.18],
      ["Classic", 0.22],
      ["Mono", 0.18],
    ]);
  });
});
