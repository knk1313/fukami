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

  it("Film は、Kodak Portra 400 の表を色の元にし、粒子を乗せる", () => {
    const [film] = lookPresets;
    expect(film.params.base).toBe("portra400");
    expect(film.effects.grain).toBeGreaterThan(0);
    // 粒子は、見えるが目立ちすぎない強さ
    expect(film.effects.grain).toBeLessThanOrEqual(0.5);
  });

  it("Film は黒を締め、中間の灰色をほとんど動かさない", () => {
    const [film] = lookPresets;
    const black = applyLook(film.params, [0, 0, 0]);
    // 黒は sRGB で 0.08 未満（白っぽく眠くしない）
    expect(Math.max(...black)).toBeLessThan(0.08);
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
