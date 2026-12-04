import { buildLut, lookPresets } from "../src/lut";
import { lookName, NO_LOOK_ID, viewfinderLut } from "../src/features/viewfinderLook";

describe("viewfinderLut", () => {
  it("何も当てない写りと、知らない id では null", () => {
    expect(viewfinderLut(NO_LOOK_ID)).toBeNull();
    expect(viewfinderLut("unknown")).toBeNull();
  });

  it("仕上げる画面と同じ計算で、33の格子のLUTを作る", () => {
    const preset = lookPresets.find((p) => p.id === "contax-t2")!;
    const lut = viewfinderLut(preset.id)!;
    expect(lut.size).toBe(33);
    expect(lut.data).toHaveLength(33 * 33 * 33 * 3);
    const expected = buildLut(preset.params, 33).data;
    expect(lut.data[1234]).toBeCloseTo(expected[1234], 6);
  });

  it("同じ写りでは、同じものを返す（ネイティブに渡し直さないため）", () => {
    expect(viewfinderLut("leica-m6")).toBe(viewfinderLut("leica-m6"));
  });

  it("札にはフィルターの名前を出す。カメラの名前は英語のまま", () => {
    expect(lookName(NO_LOOK_ID)).toBe("iPhone");
    expect(lookName("contax-t2")).toBe("Contax T2");
  });
});
