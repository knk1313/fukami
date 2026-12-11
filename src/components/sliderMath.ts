/** スライダーの位置と値の変換。画面に依らない計算だけを置き、テストで確かめる */

export interface SliderRange {
  min: number;
  max: number;
  step: number;
}

/** 値を範囲に収め、刻みに丸める。刻みの誤差（0.30000000000000004 など）は、刻みの桁で落とす */
export function snapValue(value: number, { min, max, step }: SliderRange): number {
  const clamped = Math.min(max, Math.max(min, value));
  const snapped = min + Math.round((clamped - min) / step) * step;
  const digits = decimalsOf(step) + decimalsOf(min);
  return Number(Math.min(max, snapped).toFixed(digits));
}

/** 溝の上の位置（0〜幅）から値を出す */
export function valueFromPosition(x: number, width: number, range: SliderRange): number {
  if (width <= 0) return range.min;
  const ratio = Math.min(1, Math.max(0, x / width));
  return snapValue(range.min + ratio * (range.max - range.min), range);
}

/** 値が溝のどこにあるかを、0〜1で返す */
export function fractionOf(value: number, { min, max }: Pick<SliderRange, "min" | "max">): number {
  if (max === min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/**
 * 済んだ量として塗る区間を、0〜1の始まりと終わりで返す。
 * origin を渡すと、そこから今の値までを塗る（−1〜1の調整で、0から左右に伸ばす）
 */
export function filledSpan(value: number, range: Pick<SliderRange, "min" | "max">, origin = range.min): [number, number] {
  const a = fractionOf(origin, range);
  const b = fractionOf(value, range);
  return a <= b ? [a, b] : [b, a];
}

/** 小数点以下の桁数。値の丸めと、表示の桁数に使う */
export function decimalsOf(n: number): number {
  const text = String(n);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}
