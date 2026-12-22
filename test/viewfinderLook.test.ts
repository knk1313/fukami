import { buildLut, lookPresets } from "../src/lut";
import { lookName, NO_LOOK_ID, viewfinderLut, warmViewfinderLuts } from "../src/features/viewfinderLook";

describe("viewfinderLut", () => {
  it("何も当てない写りと、知らない id では null", () => {
    expect(viewfinderLut(NO_LOOK_ID)).toBeNull();
    expect(viewfinderLut("unknown")).toBeNull();
  });

  it("仕上げる画面と同じ計算で、33の格子のLUTを作る", () => {
    const preset = lookPresets.find((p) => p.id === "leica-m6")!;
    const lut = viewfinderLut(preset.id)!;
    expect(lut.size).toBe(33);
    const bytes = Uint8Array.from(atob(lut.data), (c) => c.charCodeAt(0));
    const rgba = new Float32Array(bytes.buffer);
    expect(rgba).toHaveLength(33 * 33 * 33 * 4);
    const expected = buildLut(preset.params, 33).data;
    for (const i of [0, 411, 33 * 33 * 33 - 1]) {
      expect([...rgba.subarray(i * 4, i * 4 + 4)]).toEqual([...expected.subarray(i * 3, i * 3 + 3), 1]);
    }
  });

  it("同じ写りでは、同じものを返す（ネイティブに渡し直さないため）", () => {
    expect(viewfinderLut("leica-m6")).toBe(viewfinderLut("leica-m6"));
  });

  it("プルダウンにはフィルターの名前を出す。何も当てないときは None", () => {
    expect(lookName(NO_LOOK_ID)).toBe("None");
    expect(lookName("leica-m6")).toBe("Film");
  });
});

describe("warmViewfinderLuts", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("操作を止めないように、1つずつ間を空けて作り、作り終えたら止まる", () => {
    warmViewfinderLuts(800, 120);
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(800);
    expect(jest.getTimerCount()).toBe(1);
    jest.advanceTimersByTime(120 * lookPresets.length);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("返した関数で、残りをやめる", () => {
    const stop = warmViewfinderLuts(800, 120);
    jest.advanceTimersByTime(800);
    stop();
    expect(jest.getTimerCount()).toBe(0);
  });
});
