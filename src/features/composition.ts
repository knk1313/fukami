/** 構図の線の種類 */
export type GuideId = "thirds" | "golden" | "diagonal" | "center";

/** 線の両端。座標は、ファインダーの左上を (0, 0)、右下を (1, 1) とした割合 */
export interface GuideLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Guide {
  id: GuideId;
  /** プルダウンに出す名前 */
  name: string;
  lines: readonly GuideLine[];
}

/** 黄金比で分ける位置（1 - 1/φ）。三分割より、少し内側に寄る */
const GOLDEN = 0.381966;

const vertical = (x: number): GuideLine => ({ x1: x, y1: 0, x2: x, y2: 1 });
const horizontal = (y: number): GuideLine => ({ x1: 0, y1: y, x2: 1, y2: y });

/** プルダウンに並べる順。最初が、アプリを開いたときの線 */
export const GUIDES: readonly Guide[] = [
  { id: "thirds", name: "三分割", lines: [vertical(1 / 3), vertical(2 / 3), horizontal(1 / 3), horizontal(2 / 3)] },
  { id: "golden", name: "黄金比", lines: [vertical(GOLDEN), vertical(1 - GOLDEN), horizontal(GOLDEN), horizontal(1 - GOLDEN)] },
  {
    id: "diagonal",
    name: "対角線",
    lines: [
      { x1: 0, y1: 0, x2: 1, y2: 1 },
      { x1: 1, y1: 0, x2: 0, y2: 1 },
    ],
  },
  { id: "center", name: "中央", lines: [vertical(0.5), horizontal(0.5)] },
];

/** プルダウンで「線なし」を表す id */
export const NO_GUIDE_ID = "none";

/** プルダウンの選択肢。並びは`GUIDES`の順で、最後に「線なし」 */
export const guideChoices: readonly { id: string; label: string }[] = [
  ...GUIDES.map((g) => ({ id: g.id, label: g.name })),
  { id: NO_GUIDE_ID, label: "なし" },
];

/** プルダウンで選んだ id を、線の種類に直す。「線なし」と、知らない id は null */
export function guideFromChoice(id: string): GuideId | null {
  return GUIDES.find((g) => g.id === id)?.id ?? null;
}

export function guideById(id: GuideId): Guide {
  const guide = GUIDES.find((g) => g.id === id);
  if (!guide) throw new Error(`構図の線が見つかりません: ${id}`);
  return guide;
}

/** 線の代わりに描く印。縦横の線は、交わる所の十字と、端の短い目盛りにする。斜めの線は、そのまま引く */
export interface GuideMarks {
  /** 縦の線の位置（割合）。交わる所の十字と、上下の端の目盛りに使う */
  xs: number[];
  /** 横の線の位置（割合）。交わる所の十字と、左右の端の目盛りに使う */
  ys: number[];
  /** そのまま引く斜めの線 */
  diagonals: GuideLine[];
}

/** 構図の線を、十字と目盛りの印に直す。並びは、線を定めた順のまま */
export function guideMarks(id: GuideId): GuideMarks {
  const marks: GuideMarks = { xs: [], ys: [], diagonals: [] };
  for (const l of guideById(id).lines) {
    if (l.x1 === l.x2) marks.xs.push(l.x1);
    else if (l.y1 === l.y2) marks.ys.push(l.y1);
    else marks.diagonals.push(l);
  }
  return marks;
}
