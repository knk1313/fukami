import { useTheme, type Theme } from "@knk1313/mobile-foundation";

/**
 * fukami で mobile-foundation のテーマに足した値と、色の役割の割り当て（docs/ui.md の「変えた所」）。
 * 色はすべてテーマの色から選び、値を直接書かない。
 */
export interface StageTheme extends Theme {
  stage: {
    /** 写真とファインダーの後ろ。写真の色を見やすくするため、真っ黒にする */
    background: string;
    /** 調整の部品を載せる面 */
    sheet: string;
    /** fukami の部品（選択肢、スライダーのつまみ）で、選んでいる所の面と文字 */
    selected: string;
    selectedForeground: string;
    /** 写真の上に重ねる小さな札の面 */
    capsule: string;
  };
  /** 写真の枠と、調整の面の上の角の丸み。plain-ui の段階より大きい、fukami だけの値 */
  frameRadius: number;
  /** シャッターの直径 */
  shutterSize: number;
}

const FRAME_RADIUS = 28;
const SHUTTER_SIZE = 72;

export function stageTheme(theme: Theme): StageTheme {
  const c = theme.colors;
  return {
    ...theme,
    stage: {
      background: c.overlay,
      sheet: c.card,
      selected: c.foreground,
      selectedForeground: c.background,
      capsule: c.accent,
    },
    frameRadius: FRAME_RADIUS,
    shutterSize: SHUTTER_SIZE,
  };
}

export function useStageTheme(): StageTheme {
  return stageTheme(useTheme());
}
