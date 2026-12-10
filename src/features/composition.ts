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
  /** 切り替えたときに知らせる名前 */
  name: string;
  lines: readonly GuideLine[];
}

/** 黄金比で分ける位置（1 - 1/φ）。三分割より、少し内側に寄る */
const GOLDEN = 0.381966;

const vertical = (x: number): GuideLine => ({ x1: x, y1: 0, x2: x, y2: 1 });
const horizontal = (y: number): GuideLine => ({ x1: 0, y1: y, x2: 1, y2: y });

/** 切り替える順。最初が、アプリを開いたときの線 */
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

/** 線を出していない状態を含めた、次の線。最後の次は「線なし（null）」で、その次は最初に戻る */
export function nextGuide(current: GuideId | null): GuideId | null {
  if (current === null) return GUIDES[0].id;
  const index = GUIDES.findIndex((g) => g.id === current);
  return GUIDES[index + 1]?.id ?? null;
}

export function guideById(id: GuideId): Guide {
  const guide = GUIDES.find((g) => g.id === id);
  if (!guide) throw new Error(`構図の線が見つかりません: ${id}`);
  return guide;
}
