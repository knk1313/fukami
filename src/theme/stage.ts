import type { TextStyle } from "react-native";

/**
 * fukami の見た目の値と、色の役割の割り当て（docs/ui.md）。
 * 色はここから選び、部品に値を直接書かない。丸いボタンや、浮かぶ板のように、写真の上に重ねる面の色もここにまとめる。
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
   * 撮る画面と仕上げる画面の操作の部品（丸いボタン、札、スライダー）。camera-app-ui-template の DESIGN.md の値。
   * 押せるものはすべて丸にし、選んでいる所だけを白く塗る（docs/ui.md）
   */
  control: {
    /** 選んでいないボタンの面 */
    surface: string;
    /** 横に送る列の、端で薄くなったボタンの面 */
    surfaceFaded: string;
    /** 選んでいないボタンの上の文字と線 */
    foreground: string;
    /** 選んでいるボタンの面と、その上の文字と線 */
    selected: string;
    onSelected: string;
    /** 右上の状態の文字や、スライダーの名前のような控えめな文字 */
    muted: string;
    /** スライダーの溝と目盛り */
    track: string;
    /** 列に並べるボタンの直径 */
    sm: number;
    /** シャッターの左右に置くボタンの直径 */
    md: number;
    /** ボタンの中の文字。短い英語か、縦横比のような記号だけにする */
    labelSize: number;
    /** 右上の状態や、札の文字 */
    statusSize: number;
    /** タイマーの残りの秒数。ファインダーの真ん中に大きく出す */
    countdownSize: number;
    /** 列のボタンの間 */
    rowGap: number;
    /** 横に送る列の、端を薄くする幅 */
    edgeFade: number;
    /** フィルターの札の輪。カラーの写りは色相を一周、白黒の写りは白と灰色、None は灰色一色 */
    rings: { color: string[]; mono: string[]; none: string[] };
    /** 透明。横に送る列の端を薄くする、グラデーションの終わりに使う */
    transparent: string;
    /** 右上の小さな文字の行の高さと、上の列・下の列の高さ。2つの画面で同じにする */
    statusHeight: number;
    rowHeight: number;
    /** 札（Capsule）の内側の余白 */
    capsulePadding: { horizontal: number; vertical: number };
    /** シャッターの外の輪と内の輪の間 */
    shutterGap: number;
    /** 扇形に開く選択肢の、隣どうしの間と、扇の半径の下限 */
    fanGap: number;
    fanMinRadius: number;
  };
  /** ファインダーと仕上げる写真の枠。左右の余白と、角の丸み */
  viewfinder: { inset: number; radius: number };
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
  /** シャッターの直径 */
  shutterSize: number;
}

const SHUTTER_SIZE = 60;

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
  control: {
    surface: "#131313",
    surfaceFaded: "#050505",
    foreground: "#ffffff",
    selected: "#ffffff",
    onSelected: "#0a0808",
    muted: "#a4a09b",
    track: "#2c2c2c",
    sm: 44,
    md: 56,
    labelSize: 13,
    statusSize: 11,
    countdownSize: 96,
    rowGap: 10,
    edgeFade: 40,
    rings: {
      color: ["#ff5a5a", "#ffd23f", "#4ee17a", "#3fb8ff", "#9b6bff"],
      mono: ["#ffffff", "#555555", "#ffffff", "#555555"],
      none: ["#3a3a3a", "#3a3a3a"],
    },
    transparent: "rgba(0,0,0,0)",
    statusHeight: 28,
    rowHeight: 52,
    capsulePadding: { horizontal: 10, vertical: 5 },
    shutterGap: 3,
    fanGap: 16,
    fanMinRadius: 96,
  },
  viewfinder: { inset: 12, radius: 6 },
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
  shutterSize: SHUTTER_SIZE,
};

/** 画面と部品が使う値。暗い組の1つだけなので、Context は使わず、定数をそのまま返す */
export function useStageTheme(): StageTheme {
  return STAGE_THEME;
}
