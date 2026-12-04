import { blurAmountFor, lookPresets } from "../src/lut";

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

  it("Film（Leica M6 が目安）の特徴：低コントラスト、暗部の持ち上げ、光のにじみ、3:2、粒子", () => {
    const [leica] = lookPresets;
    expect(leica.params.contrast).toBeLessThan(0);
    expect(leica.params.shadowLift).toBeGreaterThan(0);
    expect(leica.effects.glow).toBeGreaterThan(0);
    expect(leica.effects.crop).toBe("3:2");
    expect(leica.effects.grain).toBeGreaterThan(0);
    // 粒子は、見えるが目立ちすぎない強さ（0.2 × 0.4 で、明るさの ±4% ほどの揺れ）
    expect(leica.effects.grain).toBeLessThanOrEqual(0.5);
  });
});

describe("Classic の効果", () => {
  const rf = lookPresets.find((p) => p.id === "rangefinder")!;

  it("明るいレンズの開放らしく、周辺減光と口径食があり、細部をくっきりさせ、粒子はない", () => {
    expect(rf.effects.vignette).toBeGreaterThan(0);
    expect(rf.effects.catsEye).toBeGreaterThan(0);
    expect(rf.effects.microContrast).toBeGreaterThan(0);
    expect(rf.effects.grain).toBe(0);
    expect(rf.effects.crop).toBe("3:2");
  });
});

describe("blurAmountFor", () => {
  const [leica] = lookPresets;

  it("2mにピントを合わせたときの、実際の錯乱円から決める", () => {
    // Leica: 50² ÷ (2 × 1950) = 0.641mm。半径は 0.641 ÷ 2 ÷ 36 = 0.89%、上限の3%に対して約0.30
    expect(blurAmountFor(leica.lens)).toBeCloseTo(0.2967, 3);
  });

  it("最初の値は、スライダーの真ん中より弱い", () => {
    expect(blurAmountFor(leica.lens)).toBeLessThan(0.5);
  });

  it("0〜1に収まる", () => {
    const v = blurAmountFor(leica.lens);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThanOrEqual(1);
    expect(blurAmountFor({ lens: "", focalMm: 400, fNumber: 1 })).toBe(1);
  });
});
