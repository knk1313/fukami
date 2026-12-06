import { Text as RNText, type TextProps as RNTextProps } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface TextProps extends RNTextProps {
  /** 文字の大きさと行間。既定は small */
  variant?: "body" | "small" | "caption";
  /** 文字の色。既定は通常の色、muted は控えめな色 */
  tone?: "default" | "muted";
}

/** 文字の大きさ（px）と行間の倍率 */
const VARIANTS = {
  body: { size: 16, leading: 1.625 },
  small: { size: 14, leading: 1.625 },
  caption: { size: 12, leading: 1.25 },
} as const;

/** 画面の文字。大きさ・行間・色の組を用途で選ぶ */
export function Text({ variant = "small", tone = "default", style, ...props }: TextProps) {
  const theme = useStageTheme();
  const { size, leading } = VARIANTS[variant];
  return (
    <RNText
      style={[
        { fontSize: size, lineHeight: Math.round(size * leading), fontWeight: theme.fontWeight.normal, color: tone === "muted" ? theme.colors["muted-foreground"] : theme.colors.foreground },
        style,
      ]}
      {...props}
    />
  );
}
