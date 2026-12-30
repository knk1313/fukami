import { baseLut, buildLut, neutralLook, sampleLut } from "../src/lut";

describe("baseLut（portra400）", () => {
  const lut = baseLut("portra400");

  it("33の格子で、値はすべて0〜1", () => {
    expect(lut.size).toBe(33);
    expect(lut.data.length).toBe(33 ** 3 * 3);
    expect(lut.data.every((v) => v >= 0 && v <= 1)).toBe(true);
  });

  it("中間の灰色は、ほぼ同じ明るさの灰色になる", () => {
    for (const v of sampleLut(lut, [0.5, 0.5, 0.5])) expect(Math.abs(v - 0.5)).toBeLessThanOrEqual(0.02);
  });

  it("灰色の階段で、緑が単調に増える", () => {
    const greens = Array.from({ length: 33 }, (_, i) => sampleLut(lut, [i / 32, i / 32, i / 32])[1]);
    for (let i = 1; i < greens.length; i++) expect(greens[i]).toBeGreaterThan(greens[i - 1]);
  });

  it("base だけを指定したLUTは、表と同じ色になる", () => {
    const built = buildLut({ ...neutralLook, base: "portra400" }, 33);
    expect(built.data.length).toBe(lut.data.length);
    let max = 0;
    for (let i = 0; i < lut.data.length; i++) max = Math.max(max, Math.abs(built.data[i] - lut.data[i]));
    expect(max).toBeLessThan(1e-4);
  });

  it("1回作った表を使い回す", () => {
    expect(baseLut("portra400")).toBe(lut);
  });
});
