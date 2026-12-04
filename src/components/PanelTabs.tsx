import { Text } from "@knk1313/mobile-foundation";
import { Pressable, View } from "react-native";

import { useStageTheme } from "../theme/stage";

export interface PanelTab<T extends string> {
  value: T;
  label: string;
}

export interface PanelTabsProps<T extends string> {
  tabs: readonly PanelTab<T>[];
  value: T;
  onChange: (value: T) => void;
  /** 並びの名前。読み上げで使う */
  accessibilityLabel: string;
}

/**
 * 調整の面を切り替えるタブ。並びは plain-ui の Tabs、見た目は iOS のセグメントコントロールにした fukami の部品（docs/ui.md）。
 * 選んでいるタブは、一段明るい面で示す。見た目の高さは32pxで、押せる範囲は上下に広げて44pxにする。
 */
export function PanelTabs<T extends string>({ tabs, value, onChange, accessibilityLabel }: PanelTabsProps<T>) {
  const theme = useStageTheme();
  const pad = 2;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={{
        flexDirection: "row",
        padding: pad,
        gap: 2,
        borderRadius: 9,
        backgroundColor: theme.colors.muted,
      }}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        return (
          <Pressable
            key={tab.value}
            accessibilityRole="tab"
            aria-selected={selected}
            onPress={() => onChange(tab.value)}
            // 見た目は32px。押せる範囲を上下に広げて44pxにする
            hitSlop={{ top: (theme.hitSize - 32) / 2, bottom: (theme.hitSize - 32) / 2 }}
            style={{
              flex: 1,
              height: 32 - pad * 2,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 7,
              backgroundColor: selected ? theme.colors.input : "transparent",
            }}
          >
            <Text
              variant="small"
              numberOfLines={1}
              style={{
                fontWeight: theme.fontWeight.medium,
                color: theme.colors.foreground,
              }}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
