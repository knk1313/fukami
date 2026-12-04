import { blurAmountFor, lookPresets } from "../src/lut";

describe("lookPresets", () => {
  it("カメラの名前を英語のまま、2種類だけ用意する", () => {
    expect(lookPresets.map((p) => p.name)).toEqual(["Contax T2", "Leica M6"]);
  });

  it("id は重ならない", () => {
    expect(new Set(lookPresets.map((p) => p.id)).size).toBe(lookPresets.length);
  });

  it("効果は、それぞれのカメラの特徴にだけ付く", () => {
    const [contax, leica] = lookPresets;
    // Contax T2：局所コントラストと周辺減光
    expect(contax.effects.clarity).toBeGreaterThan(0);
    expect(contax.effects.vignette).toBeGreaterThan(0);
    expect(contax.params.saturation).toBeGreaterThan(0);
    expect(contax.params.contrast).toBeGreaterThan(0);
    // Leica M6：低コントラスト、暗部の持ち上げ、光のにじみ
    expect(leica.params.contrast).toBeLessThan(0);
    expect(leica.params.shadowLift).toBeGreaterThan(0);
    expect(leica.effects.glow).toBeGreaterThan(0);
    // どちらも、実機の35mm判と同じ3:2に切り出す
    for (const p of lookPresets) expect(p.effects.crop).toBe("3:2");
    // どちらにも、見える程度の粒子が付く
    for (const p of lookPresets) expect(p.effects.grain).toBeGreaterThanOrEqual(0.4);
  });
});

describe("blurAmountFor", () => {
  const [contax, leica] = lookPresets;

  it("Leica M6（f/2、50mm）のほうが、Contax T2（f/2.8、38mm）より背景を大きくぼかす", () => {
    expect(blurAmountFor(leica.lens)).toBeGreaterThan(blurAmountFor(contax.lens));
  });

  it("2mにピントを合わせたときの、実際の錯乱円から決める", () => {
    // Leica: 50² ÷ (2 × 1950) = 0.641mm。半径は 0.641 ÷ 2 ÷ 36 = 0.89%、上限の3%に対して約0.30
    expect(blurAmountFor(leica.lens)).toBeCloseTo(0.2967, 3);
    expect(blurAmountFor(contax.lens)).toBeCloseTo(0.1217, 3);
  });

  it("最初の値は、スライダーの真ん中より弱い", () => {
    for (const p of lookPresets) expect(blurAmountFor(p.lens)).toBeLessThan(0.5);
  });

  it("0〜1に収まる", () => {
    for (const p of lookPresets) {
      const v = blurAmountFor(p.lens);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(blurAmountFor({ lens: "", focalMm: 400, fNumber: 1 })).toBe(1);
  });
});
