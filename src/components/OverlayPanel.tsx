import { Button, Text } from "@knk1313/mobile-foundation";
import type { ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface OverlayPanelProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** 外側の配置だけに使う */
  style?: StyleProp<ViewStyle>;
}

/** 撮る画面で、札を触るとファインダーの下側に重なって開く面（docs/capture.md）。見出しと「閉じる」を上に置く */
export function OverlayPanel({ title, onClose, children, style }: OverlayPanelProps) {
  const theme = useStageTheme();
  return (
    <View
      style={[
        {
          gap: theme.spacing.s,
          padding: theme.spacing.m,
          borderRadius: theme.frameRadius - theme.spacing.s,
          backgroundColor: theme.stage.sheet,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.s }}>
        <Text variant="subheading" style={{ flex: 1 }}>
          {title}
        </Text>
        <Button variant="ghost" size="sm" onPress={onClose}>
          閉じる
        </Button>
      </View>
      {children}
    </View>
  );
}
