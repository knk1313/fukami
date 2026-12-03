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
 * 調整の面を切り替えるタブ。並びは plain-ui の Tabs、見た目はセグメントコントロールの丸い形にした fukami の部品（docs/ui.md）。
 * 選んでいるタブは面と文字の色で示し、文字の太さと余白は変えない。高さは44px。
 */
export function PanelTabs<T extends string>({ tabs, value, onChange, accessibilityLabel }: PanelTabsProps<T>) {
  const theme = useStageTheme();
  const pad = theme.spacing.xs;
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      style={{
        flexDirection: "row",
        padding: pad,
        borderRadius: theme.radius.full,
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
            // 見た目は36pxなので、押せる範囲を上下に広げて44pxにする
            hitSlop={{ top: pad, bottom: pad }}
            style={{
              flex: 1,
              height: theme.hitSize - pad * 2,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: theme.radius.full,
              backgroundColor: selected ? theme.stage.selected : "transparent",
            }}
          >
            <Text
              variant="small"
              numberOfLines={1}
              style={{
                fontWeight: theme.fontWeight.medium,
                color: selected ? theme.stage.selectedForeground : theme.colors.foreground,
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
