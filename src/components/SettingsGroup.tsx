import { Children, type ReactNode } from "react";
import { View } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface SettingsGroupProps {
  children: ReactNode;
}

/** スライダーなどを、丸い面に縦に並べる部品。項目の間に細い線を引く（iOS の設定の並べ方） */
export function SettingsGroup({ children }: SettingsGroupProps) {
  const theme = useStageTheme();
  const items = Children.toArray(children);
  return (
    <View style={{ borderRadius: 10, backgroundColor: theme.colors.muted, paddingHorizontal: theme.spacing.m }}>
      {items.map((child, i) => (
        <View
          key={i}
          style={{
            paddingVertical: theme.spacing.s,
            borderBottomWidth: i < items.length - 1 ? 0.5 : 0,
            borderBottomColor: theme.colors.border,
          }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}
