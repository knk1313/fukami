import { GUIDES, guideById, nextGuide } from "../src/features/composition";

describe("composition", () => {
  it("すべての線が、ファインダーの中（0〜1）に収まる", () => {
    for (const guide of GUIDES) {
      for (const { x1, y1, x2, y2 } of guide.lines) {
        for (const v of [x1, y1, x2, y2]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("三分割は、縦2本・横2本で、3等分の位置に引く", () => {
    const xs = guideById("thirds").lines.filter((l) => l.x1 === l.x2).map((l) => l.x1);
    expect(xs).toHaveLength(2);
    expect(xs[0]).toBeCloseTo(1 / 3, 6);
    expect(xs[1]).toBeCloseTo(2 / 3, 6);
    expect(guideById("thirds").lines).toHaveLength(4);
  });

  it("黄金比の線は、画面の端から約0.382と約0.618の位置で、左右・上下が対称", () => {
    const xs = guideById("golden").lines.filter((l) => l.x1 === l.x2).map((l) => l.x1);
    expect(xs[0]).toBeCloseTo(0.382, 3);
    expect(xs[1]).toBeCloseTo(0.618, 3);
    expect(xs[0] + xs[1]).toBeCloseTo(1, 6);
  });

  it("対角線は、角から角へ2本、中央は真ん中の十字", () => {
    expect(guideById("diagonal").lines).toEqual([
      { x1: 0, y1: 0, x2: 1, y2: 1 },
      { x1: 1, y1: 0, x2: 0, y2: 1 },
    ]);
    expect(guideById("center").lines).toEqual([
      { x1: 0.5, y1: 0, x2: 0.5, y2: 1 },
      { x1: 0, y1: 0.5, x2: 1, y2: 0.5 },
    ]);
  });

  it("切り替えると、順に進み、最後の次は線なし、その次は最初に戻る", () => {
    const seen: (string | null)[] = [];
    let current = nextGuide(null);
    for (let i = 0; i < GUIDES.length + 1; i++) {
      seen.push(current);
      current = nextGuide(current);
    }
    expect(seen).toEqual([...GUIDES.map((g) => g.id), null]);
    expect(current).toBe(GUIDES[0].id);
  });

  it("線の種類のidは重ならない", () => {
    expect(new Set(GUIDES.map((g) => g.id)).size).toBe(GUIDES.length);
  });
});
