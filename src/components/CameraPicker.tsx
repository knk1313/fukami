import { Text } from "@knk1313/mobile-foundation";
import { useEffect, useRef, useState } from "react";
import { type LayoutChangeEvent, Pressable, ScrollView, type ScrollViewInstance, View } from "react-native";

import { useStageTheme } from "../theme/stage";
import { CameraIcon, type CameraKind } from "./CameraIcon";

export interface CameraOption {
  id: string;
  name: string;
  kind: CameraKind;
}

export interface CameraPickerProps {
  options: readonly CameraOption[];
  value: string;
  onChange: (id: string) => void;
  /** 絵の幅 */
  iconWidth: number;
  /** true なら、横にスクロールして、真ん中に止まったものを選ぶ。false なら、真ん中に並べて、触って選ぶ */
  scroll?: boolean;
  accessibilityLabel: string;
}

const GAP = 4;

/**
 * カメラの絵を並べて、フィルターを選ぶ部品。選んでいるものは白く、少し大きく、名前に白い札を付ける。
 * スクロールするときは、止まったときに真ん中にあるものを選ぶ（iOS の純正カメラのレンズの選び方と同じ形）
 */
export function CameraPicker({ options, value, onChange, iconWidth, scroll = false, accessibilityLabel }: CameraPickerProps) {
  const theme = useStageTheme();
  const itemWidth = iconWidth + theme.spacing.m;
  const [width, setWidth] = useState(0);
  const ref = useRef<ScrollViewInstance>(null);
  const index = Math.max(
    0,
    options.findIndex((o) => o.id === value),
  );

  // 選ぶ値が外から変わったら、そのものを真ん中に寄せる
  useEffect(() => {
    if (scroll) ref.current?.scrollTo({ x: index * (itemWidth + GAP), animated: true });
  }, [scroll, index, itemWidth]);

  const items = options.map((o) => {
    const selected = o.id === value;
    return (
      <Pressable
        key={o.id}
        accessibilityRole="radio"
        accessibilityLabel={o.name}
        aria-checked={selected}
        onPress={() => onChange(o.id)}
        style={{ width: itemWidth, minHeight: theme.hitSize, alignItems: "center", gap: theme.spacing.xs }}
      >
        <View style={{ transform: [{ scale: selected ? 1.08 : 0.92 }] }}>
          <CameraIcon kind={o.kind} width={iconWidth} color={selected ? theme.stage.selected : theme.colors["muted-foreground"]} />
        </View>
        <View
          style={{
            paddingHorizontal: theme.spacing.s,
            paddingVertical: 2,
            borderRadius: theme.radius.full,
            backgroundColor: selected ? theme.stage.selected : "transparent",
          }}
        >
          <Text
            variant="caption"
            style={{
              fontWeight: theme.fontWeight.medium,
              color: selected ? theme.stage.selectedForeground : theme.colors["muted-foreground"],
            }}
          >
            {o.name}
          </Text>
        </View>
      </Pressable>
    );
  });

  if (!scroll) {
    return (
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={accessibilityLabel}
        style={{ flexDirection: "row", justifyContent: "center", gap: GAP }}
      >
        {items}
      </View>
    );
  }

  const pad = Math.max(0, (width - itemWidth) / 2);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      snapToInterval={itemWidth + GAP}
      decelerationRate="fast"
      contentContainerStyle={{ gap: GAP, paddingHorizontal: pad }}
      onMomentumScrollEnd={(e) => {
        const next = Math.round(e.nativeEvent.contentOffset.x / (itemWidth + GAP));
        const option = options[Math.min(Math.max(next, 0), options.length - 1)];
        if (option && option.id !== value) onChange(option.id);
      }}
    >
      {items}
    </ScrollView>
  );
}
