import { Text } from "@knk1313/mobile-foundation";
import { useEffect, useState } from "react";
import { Animated, Pressable, View } from "react-native";

import { springConfig } from "../features/motion";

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
  const [width, setWidth] = useState(0);
  const [slide] = useState(() => new Animated.Value(0));
  const index = Math.max(0, tabs.findIndex((t) => t.value === value));
  const segment = tabs.length > 0 ? Math.max(0, width - pad * 2) / tabs.length : 0;
  useEffect(() => {
    Animated.spring(slide, { toValue: index * segment, ...springConfig }).start();
  }, [slide, index, segment]);
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        flexDirection: "row",
        padding: pad,
        borderRadius: theme.radius.full,
        backgroundColor: theme.colors.muted,
      }}
    >
      {/* 選んでいるタブの下で、面がバネで滑る */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: pad,
          left: pad,
          width: segment,
          height: theme.hitSize - pad * 2,
          borderRadius: theme.radius.full,
          backgroundColor: theme.stage.selected,
          transform: [{ translateX: slide }],
        }}
      />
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
