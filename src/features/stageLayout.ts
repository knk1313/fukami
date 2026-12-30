/** 撮る画面と仕上げる画面の、向きごとの置き場所（docs/ui.md）。画面に依らない計算だけを置き、テストで確かめる */

export interface StageLayoutInput {
  /** アプリの窓の大きさ */
  width: number;
  height: number;
  insets: { top: number; right: number; bottom: number; left: number };
  metrics: {
    /** 写真の枠のまわりの余白 */
    inset: number;
    /** 縦の画面で、右上の小さな文字の行の高さ */
    statusHeight: number;
    /** 操作の列をすべて並べるのに要る高さ（下の安全域を含む） */
    controlsHeight: number;
    /** 横の画面で、操作を置く右の列の幅の下限 */
    sideWidth: number;
  };
  /** 折りたたみの iPhone を半開きにしたときの、折り目の帯。画面の左上から測る。なければ null */
  fold?: { x: number; y: number; width: number; height: number } | null;
}

export interface StageLayout {
  /** 横に並べるか（写真が左、操作が右） */
  landscape: boolean;
  /** 写真の枠。いつも 3:4 か 4:3 で、足りないときは比を保ったまま小さくする */
  slot: { width: number; height: number };
  /** 写真の枠の手前（縦の画面では上、横の画面では左）と、枠と操作の間の空き */
  before: number;
  after: number;
}

/**
 * 写真の枠の大きさを決める。高さの足りない画面で枠を縦にだけ縮めると、ファインダーの映像が切れ、
 * 撮れる写真と構図が変わるので、必ず比を保つ。
 * 半開きのときは、折り目の手前に写真、向こうに操作を置き、どちらも折り目にかからないようにする
 */
export function stageLayout({ width, height, insets, metrics, fold }: StageLayoutInput): StageLayout {
  const landscape = width > height;
  const { inset } = metrics;
  const start = landscape ? Math.max(insets.left, inset) : insets.top + metrics.statusHeight;
  // 折り目が、写真と操作を分ける向き（横の画面では縦の帯、縦の画面では横の帯）で、写真を置ける所にあるときだけ使う
  const crosses = fold ? (landscape ? fold.height > fold.width : fold.width > fold.height) : false;
  const foldStart = fold && crosses ? (landscape ? fold.x : fold.y) : 0;
  const foldEnd = fold && crosses ? (landscape ? fold.x + fold.width : fold.y + fold.height) : 0;
  const split = foldStart > start;
  let availableWidth = landscape
    ? width - start - Math.max(insets.right, inset) - metrics.sideWidth - inset
    : width - insets.left - insets.right - inset * 2;
  let availableHeight = landscape
    ? height - Math.max(insets.top, inset) - Math.max(insets.bottom, inset)
    : height - start - metrics.controlsHeight;
  if (split && landscape) availableWidth = foldStart - start;
  if (split && !landscape) availableHeight = foldStart - start;
  const ratio = landscape ? 4 / 3 : 3 / 4;
  const slotWidth = Math.max(0, Math.min(availableWidth, availableHeight * ratio));
  const slot = { width: slotWidth, height: slotWidth / ratio };
  if (!split) return { landscape, slot, before: 0, after: landscape ? inset : 0 };
  // 折り目の手前の面の真ん中に写真を置き、操作は折り目の向こうから始める
  const length = landscape ? slot.width : slot.height;
  const before = Math.max(0, (foldStart - start - length) / 2);
  return { landscape, slot, before, after: foldEnd - start - before - length };
}
