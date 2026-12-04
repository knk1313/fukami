/** ファインダーのヒストグラムの形と、白とびの知らせ方（docs/capture.md） */

/** 白とびの割合がこれ以上なら、知らせる（0.5%） */
export const CLIP_WARNING = 0.005;

/** 白とびの割合を「0.5」「3」のような百分率の数で書く。1%未満は小数1桁にする（知らせ始める0.5%を「1%」と見せないため） */
export function formatClipped(clipped: number): string {
  const percent = clipped * 100;
  if (percent < 1) return (Math.round(percent * 10) / 10).toFixed(1);
  return `${Math.round(percent)}`;
}

/**
 * 明るさごとの数から、塗りつぶしたグラフの形（SVG の path）を作る。
 * 一番多い所を高さいっぱいにし、少ない所も見えるように平方根で縮める
 */
export function histogramPath(bins: readonly number[], width: number, height: number): string {
  if (bins.length === 0 || width <= 0 || height <= 0) return "";
  const peak = Math.sqrt(Math.max(...bins));
  if (!(peak > 0)) return `M0 ${height} L${width} ${height} Z`;
  const step = width / bins.length;
  const parts = [`M0 ${height}`];
  bins.forEach((count, i) => {
    const y = height - (Math.sqrt(Math.max(0, count)) / peak) * height;
    parts.push(`L${(i * step).toFixed(2)} ${y.toFixed(2)}`, `L${((i + 1) * step).toFixed(2)} ${y.toFixed(2)}`);
  });
  parts.push(`L${width} ${height}`, "Z");
  return parts.join(" ");
}

/** ヒストグラムの1回分。bins は暗い方から明るい方への割合、clipped は白とびの割合 */
export interface HistogramSample {
  bins: readonly number[];
  clipped: number;
}

/**
 * 届いたヒストグラムを、グラフの部品にだけ渡す入れ物。
 * 1秒に5回届くので、撮る画面全体を描き直さないよう、画面の状態には持たない（useSyncExternalStore で読む）
 */
export interface HistogramFeed {
  /** 新しい値を置く。null で消す */
  push(sample: HistogramSample | null): void;
  get(): HistogramSample | null;
  subscribe(listener: () => void): () => void;
}

export function createHistogramFeed(): HistogramFeed {
  let current: HistogramSample | null = null;
  const listeners = new Set<() => void>();
  return {
    push(sample) {
      if (sample === current) return;
      current = sample;
      listeners.forEach((listener) => listener());
    },
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
