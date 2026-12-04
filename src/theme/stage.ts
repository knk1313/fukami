import { useTheme, type Theme } from "@knk1313/mobile-foundation";
import { useMemo } from "react";

/**
 * fukami で mobile-foundation のテーマに足した値と、色の役割の割り当て（docs/ui.md の「変えた所」）。
 * 色はテーマの色から選び、部品に値を直接書かない。テーマにない fukami だけの色（ガラス風の面、浮かぶ板）は、ここにまとめる。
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
  /**
   * 写真の上でも浮いて見える、ガラス風の丸い面（GlassSurface）と、その上の文字・線。
   * iOS のコントロールセンターに寄せた、fukami だけの値（docs/ui.md）
   */
  glass: {
    /** 切れているときの面。上から下へのグラデーション。青みのある灰色の半透明 */
    offFill: string[];
    /** 切れているときの縁の光。上の縁が明るく、下の縁にもうっすら反射が残る */
    rim: string[];
    rimStops: number[];
    /** 入っているときの面。ほぼ不透明の白 */
    onFill: string[];
    /** 切れている面の上の文字と線 */
    foreground: string;
    /** 入っている面の上の文字と線 */
    onForeground: string;
  };
  /** 写真の上に浮かぶ暗い板（プルダウンメニューの面、トースト）。iPhone のメニューと通知に寄せた、fukami だけの値 */
  float: {
    background: string;
    /** background を不透明にした色。板の上の小さな印の縁取りに使う */
    solid: string;
    /** 板の縁の線 */
    border: string;
    /** 項目の間の線 */
    divider: string;
    /** 押している項目の面 */
    pressed: string;
    /** 板の上の文字と線 */
    foreground: string;
    /** 補足の文字 */
    secondary: string;
    /** さらに控えめな文字（時刻など） */
    tertiary: string;
    shadow: string;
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
    glass: {
      offFill: ["rgba(128,136,150,0.46)", "rgba(92,100,114,0.52)"],
      rim: ["rgba(255,255,255,0.62)", "rgba(255,255,255,0.10)", "rgba(255,255,255,0.10)", "rgba(255,255,255,0.34)"],
      rimStops: [0, 0.3, 0.7, 1],
      onFill: ["rgba(252,252,252,0.98)", "rgba(244,246,250,0.98)"],
      foreground: "#ffffff",
      onForeground: "#1c1c1e",
    },
    float: {
      background: "rgba(44,44,46,0.94)",
      solid: "rgb(44,44,46)",
      border: "rgba(255,255,255,0.14)",
      divider: "rgba(255,255,255,0.18)",
      pressed: "rgba(255,255,255,0.12)",
      foreground: "#ffffff",
      secondary: "rgba(255,255,255,0.72)",
      tertiary: "rgba(255,255,255,0.5)",
      shadow: "#000000",
    },
    frameRadius: FRAME_RADIUS,
    shutterSize: SHUTTER_SIZE,
  };
}

export function useStageTheme(): StageTheme {
  const theme = useTheme();
  // 描き直しのたびに作り直さない
  return useMemo(() => stageTheme(theme), [theme]);
}
