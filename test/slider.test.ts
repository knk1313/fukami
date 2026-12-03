import { filledSpan, fractionOf, snapValue, valueFromPosition } from "../src/components/sliderMath";

const percent = { min: 0, max: 1, step: 0.1 };
const signed = { min: -1, max: 1, step: 0.05 };
const hue = { min: 0, max: 360, step: 15 };

describe("snapValue", () => {
  test("範囲の外の値は、端に収める", () => {
    expect(snapValue(1.4, percent)).toBe(1);
    expect(snapValue(-0.2, percent)).toBe(0);
  });

  test("刻みに丸め、小数の誤差を残さない", () => {
    expect(snapValue(0.34, percent)).toBe(0.3);
    expect(snapValue(0.1 + 0.2, percent)).toBe(0.3);
    expect(snapValue(-0.123, signed)).toBe(-0.1);
    expect(snapValue(100, hue)).toBe(105);
  });
});

describe("valueFromPosition", () => {
  test("溝の左端は最小、右端は最大、真ん中は中ほどの値になる", () => {
    expect(valueFromPosition(0, 200, signed)).toBe(-1);
    expect(valueFromPosition(200, 200, signed)).toBe(1);
    expect(valueFromPosition(100, 200, signed)).toBe(0);
  });

  test("溝の外を触っても、範囲の中に収める", () => {
    expect(valueFromPosition(-30, 200, percent)).toBe(0);
    expect(valueFromPosition(260, 200, percent)).toBe(1);
  });

  test("幅がまだ決まっていないときは、最小の値を返す", () => {
    expect(valueFromPosition(50, 0, hue)).toBe(0);
  });
});

describe("fractionOf と filledSpan", () => {
  test("値の位置を0〜1で返す", () => {
    expect(fractionOf(0, signed)).toBe(0.5);
    expect(fractionOf(270, hue)).toBe(0.75);
  });

  test("origin を省くと、左端から今の値までを塗る", () => {
    expect(filledSpan(0.4, percent)).toEqual([0, 0.4]);
  });

  test("origin を渡すと、そこから今の値までを、左右どちらにも塗る", () => {
    expect(filledSpan(0.5, signed, 0)).toEqual([0.5, 0.75]);
    expect(filledSpan(-0.5, signed, 0)).toEqual([0.25, 0.5]);
  });
});
