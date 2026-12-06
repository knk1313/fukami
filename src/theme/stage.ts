import type { TextStyle } from "react-native";

/**
 * fukami の見た目の値と、色の役割の割り当て（docs/ui.md）。
 * 色はここから選び、部品に値を直接書かない。ガラス風の面、浮かぶ板のように、写真の上に重ねる面の色もここにまとめる。
 */

/** 色。写真の後ろを真っ黒にした、暗い組。使っているものだけを持つ */
const colors = {
  background: "#121212",
  card: "#1c1c1c",
  muted: "#292929",
  secondary: "#212121",
  accent: "#333333",
  foreground: "#f5f5f5",
  "muted-foreground": "#919191",
  "secondary-foreground": "#f5f5f5",
  icon: "#737373",
  border: "#333333",
  overlay: "#000000",
  "info-solid": "#008da6",
  "danger-solid": "#ec0000",
  "success-solid": "#259d63",
} as const;

/** 余白と間隔の5段階。迷ったら m にする。段階の外の値を使わない */
const spacing = { xs: 4, s: 8, m: 16, l: 24, ll: 32 } as const;

/** 角の丸み */
const radius = { sm: 4, md: 6, lg: 8, full: 9999 } as const;

const fontWeight = { normal: "400", medium: "500", semibold: "600", bold: "700" } as const satisfies Record<string, TextStyle["fontWeight"]>;

const iconSize = { sm: 16, md: 20, lg: 24 } as const;

/** 押せる範囲の下限 */
const HIT_SIZE = 44;

export interface StageTheme {
  /** 色。暗い組の値だけを持つ（写真が主役の画面なので、端末の設定にかかわらず暗くする） */
  colors: typeof colors;
  /** 余白と間隔の段階 */
  spacing: typeof spacing;
  /** 角の丸み */
  radius: typeof radius;
  /** 文字の太さ */
  fontWeight: typeof fontWeight;
  /** アイコンの大きさ */
  iconSize: typeof iconSize;
  /** 押せる範囲の下限 */
  hitSize: number;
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
  /** 写真の枠と、調整の面の上の角の丸み。ほかの部品の角より大きい、fukami だけの値 */
  frameRadius: number;
  /** シャッターの直径 */
  shutterSize: number;
}

const FRAME_RADIUS = 28;
const SHUTTER_SIZE = 72;

const STAGE_THEME: StageTheme = {
  colors,
  spacing,
  radius,
  fontWeight,
  iconSize,
  hitSize: HIT_SIZE,
  stage: {
    background: colors.overlay,
    sheet: colors.card,
    selected: colors.foreground,
    selectedForeground: colors.background,
    capsule: colors.accent,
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

/** 画面と部品が使う値。暗い組の1つだけなので、Context は使わず、定数をそのまま返す */
export function useStageTheme(): StageTheme {
  return STAGE_THEME;
}
