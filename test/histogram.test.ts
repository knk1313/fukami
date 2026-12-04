import { createHistogramFeed, formatClipped, histogramPath } from "../src/features/histogram";

describe("histogramPath", () => {
  it("空の段や大きさのないグラフでは、何も描かない", () => {
    expect(histogramPath([], 96, 48)).toBe("");
    expect(histogramPath([0.5, 0.5], 0, 48)).toBe("");
  });

  it("すべて0なら、底の線だけにする", () => {
    expect(histogramPath([0, 0, 0], 96, 48)).toBe("M0 48 L96 48 Z");
  });

  it("一番多い段を高さいっぱいにし、段ごとに平らな線で描く", () => {
    const path = histogramPath([0.25, 1], 100, 40);
    // 0.25 は平方根で 0.5 になり、高さの半分まで上がる
    expect(path).toBe("M0 40 L0.00 20.00 L50.00 20.00 L50.00 0.00 L100.00 0.00 L100 40 Z");
  });
});

describe("formatClipped", () => {
  it("1%未満は小数1桁、それ以上は整数で書く", () => {
    expect(formatClipped(0.005)).toBe("0.5");
    expect(formatClipped(0.0149)).toBe("1");
    expect(formatClipped(0.234)).toBe("23");
  });
});

describe("createHistogramFeed", () => {
  it("置いた値を返し、変わったときだけ知らせる", () => {
    const feed = createHistogramFeed();
    const listener = jest.fn();
    const unsubscribe = feed.subscribe(listener);
    expect(feed.get()).toBeNull();

    const sample = { bins: [1], clipped: 0 };
    feed.push(sample);
    feed.push(sample);
    expect(feed.get()).toBe(sample);
    expect(listener).toHaveBeenCalledTimes(1);

    feed.push(null);
    expect(feed.get()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    feed.push(sample);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
