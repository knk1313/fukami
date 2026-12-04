import type { CameraControlRanges, CameraStatusEvent } from "../modules/fukami-depth/src/FukamiDepth.types";
import {
  biasRange,
  chipTexts,
  formatKelvin,
  formatShutter,
  formatStops,
  ISO_STOPS,
  nearestIndex,
  seedExposure,
  seedWhiteBalance,
  SHUTTER_STOPS,
  stopsWithin,
} from "../src/features/exposure";

const ranges: CameraControlRanges = {
  minISO: 32,
  maxISO: 3072,
  minDuration: 1 / 50000,
  maxDuration: 1,
  minBias: -8,
  maxBias: 8,
  manualExposure: true,
  manualWhiteBalance: true,
  manualFocus: true,
  pointOfInterest: true,
};

const status: CameraStatusEvent = {
  iso: 400,
  duration: 1 / 120,
  exposureBias: 0.3,
  exposureOffset: -1.04,
  whiteBalance: 5234,
  lensPosition: 0.42,
  exposureAuto: true,
  whiteBalanceAuto: true,
  focusAuto: true,
  locked: false,
};

describe("stopsWithin", () => {
  it("端末の範囲に入る刻みを並べ、両端に端末の端の値を置く", () => {
    const stops = stopsWithin(ISO_STOPS, ranges.minISO, ranges.maxISO);
    expect(stops[0]).toBe(32);
    expect(stops[1]).toBe(40);
    expect(stops.at(-2)).toBe(2500);
    expect(stops.at(-1)).toBe(3072);
  });

  it("端の値とほとんど同じ刻みは、端の値にまとめる", () => {
    // 上限 3210 と 3200 の差は 0.005段なので、3200 は上限にまとめる
    expect(stopsWithin(ISO_STOPS, 25, 3210)).not.toContain(3200);
    expect(stopsWithin(ISO_STOPS, 25, 3210).at(-1)).toBe(3210);
  });

  it("範囲が1点しかないときは、その値だけを返す", () => {
    expect(stopsWithin(ISO_STOPS, 100, 100)).toEqual([100]);
  });

  it("シャッター速度は、速い順に並ぶ", () => {
    const stops = stopsWithin(SHUTTER_STOPS, ranges.minDuration, ranges.maxDuration);
    for (let i = 1; i < stops.length; i++) expect(stops[i]).toBeGreaterThan(stops[i - 1]);
    expect(stops.at(-1)).toBe(1);
  });
});

describe("nearestIndex", () => {
  it("比で一番近い刻みを選ぶ", () => {
    expect(nearestIndex(ISO_STOPS, 110)).toBe(ISO_STOPS.indexOf(100));
    expect(nearestIndex(ISO_STOPS, 115)).toBe(ISO_STOPS.indexOf(125));
    expect(nearestIndex(SHUTTER_STOPS, 1 / 120)).toBe(SHUTTER_STOPS.indexOf(1 / 125));
  });
});

describe("書き方", () => {
  it("シャッター速度は、1/4秒より速ければ分数、遅ければ秒で書く", () => {
    expect(formatShutter(1 / 125)).toBe("1/125");
    expect(formatShutter(1 / 8000)).toBe("1/8000");
    expect(formatShutter(1 / 4)).toBe("1/4");
    expect(formatShutter(0.3)).toBe("0.3秒");
    expect(formatShutter(0.0001562)).toBe("1/6400");
    expect(formatShutter(1 / 121)).toBe("1/121");
    expect(formatShutter(0.5)).toBe("0.5秒");
    expect(formatShutter(1)).toBe("1秒");
    expect(formatShutter(0)).toBe("—");
  });

  it("色温度は50Kの刻みで書く", () => {
    expect(formatKelvin(5234)).toBe("5250K");
    expect(formatKelvin(undefined)).toBe("—");
  });

  it("段の数は、符号つきの小数1桁で書く", () => {
    expect(formatStops(0.33)).toBe("+0.3");
    expect(formatStops(-1.04)).toBe("−1.0");
    expect(formatStops(0.02)).toBe("0.0");
  });
});

describe("biasRange", () => {
  it("端末の範囲が広くても ±3段までにする", () => {
    expect(biasRange(ranges)).toEqual({ min: -3, max: 3 });
    expect(biasRange({ minBias: -2, maxBias: 2 })).toEqual({ min: -2, max: 2 });
  });
});

describe("手動に切り替えるときの最初の値", () => {
  it("今の値を、端末の範囲に収めて使う", () => {
    expect(seedExposure(status, ranges)).toEqual({ iso: 400, duration: 1 / 120 });
    expect(seedExposure({ ...status, iso: 10 }, ranges).iso).toBe(32);
    expect(seedExposure(null, ranges)).toEqual({ iso: 100, duration: 1 / 60 });
  });

  it("色温度は100Kの刻みに丸める。読めないときは5500K", () => {
    expect(seedWhiteBalance(status)).toBe(5200);
    expect(seedWhiteBalance({ ...status, whiteBalance: 1800 })).toBe(2500);
    expect(seedWhiteBalance(null)).toBe(5500);
  });
});

describe("chipTexts", () => {
  it("値がまだ届いていないときは「—」を出す", () => {
    const chips = chipTexts(null);
    expect(chips.map((c) => c.kind)).toEqual(["iso", "shutter", "whiteBalance", "bias", "focus"]);
    expect(chips[0].value).toBe("—");
  });

  it("端末に任せた露出では露出補正を、手動の露出では測った明るさとの差を出す", () => {
    expect(chipTexts(status)[3]).toMatchObject({ label: "EV", value: "+0.3" });
    expect(chipTexts({ ...status, exposureAuto: false })[3]).toMatchObject({ label: "測光", value: "−1.0" });
  });

  it("手動のピントでは、位置を出す", () => {
    expect(chipTexts(status)[4]).toMatchObject({ label: "AF", value: "" });
    expect(chipTexts({ ...status, focusAuto: false })[4]).toMatchObject({ label: "MF", value: "42" });
  });
});
