import { Canvas, Circle, SweepGradient, vec } from "@shopify/react-native-skia";
import { useState } from "react";
import { ActivityIndicator, Animated, Image, Pressable, Text, View } from "react-native";

import { springConfig } from "../features/motion";
import { useStageTheme } from "../theme/stage";
import { Icon, type IconName } from "./Icon";

export interface ControlButtonProps {
  /** 読み上げの名前（日本語） */
  accessibilityLabel: string;
  /** ボタンの中に出す、短い英語か記号（「4:3」「1×」「Off」）。icon と thumbnailUri がないときに使う */
  label?: string;
  icon?: IconName;
  /** 写真のサムネイル（「写真から選ぶ」）。あれば、丸いボタンいっぱいに写真を出す */
  thumbnailUri?: string | null;
  /** 列に並べる44px（sm）か、シャッターの左右に置く56px（md） */
  size?: "sm" | "md";
  /** 選べるボタンのとき、選んでいるか。指定すると、選んでいる間は白く塗る */
  selected?: boolean;
  /** フィルターの札のとき、外側の輪の色。並べた色で輪を一周塗る */
  ring?: readonly string[];
  disabled?: boolean;
  /** 処理中。中身の代わりに回る印を出し、押しても何もしない */
  pending?: boolean;
  onPress?: () => void;
}

const RING = 2;

/**
 * 丸い操作ボタン。撮る画面と仕上げる画面の、押せるものはすべてこれにする（docs/ui.md）。
 * 選んでいないときは黒に近い面、選んでいるときは白い面に暗い文字・線。押している間は少し縮み、離すとバネで戻る
 */
export function ControlButton({ accessibilityLabel, label, icon, thumbnailUri, size = "sm", selected, ring, disabled, pending, onPress }: ControlButtonProps) {
  const theme = useStageTheme();
  const diameter = size === "md" ? theme.control.md : theme.control.sm;
  const [scale] = useState(() => new Animated.Value(1));
  const press = (to: number) => Animated.spring(scale, { toValue: to, ...springConfig }).start();
  const inactive = Boolean(disabled || pending);
  const on = Boolean(selected);
  const ink = on ? theme.control.onSelected : theme.control.foreground;
  const inner = ring ? diameter - RING * 2 : diameter;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-selected={selected}
      aria-disabled={inactive}
      aria-busy={Boolean(pending)}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => press(0.92)}
      onPressOut={() => press(1)}
      // 押せる範囲は44px より狭くしない
      hitSlop={Math.max(0, (theme.hitSize - diameter) / 2)}
    >
      <Animated.View style={{ width: diameter, height: diameter, opacity: disabled && !pending ? 0.35 : 1, transform: [{ scale }] }}>
        {ring ? (
          <Canvas style={{ position: "absolute", width: diameter, height: diameter }} pointerEvents="none">
            <Circle cx={diameter / 2} cy={diameter / 2} r={diameter / 2 - RING / 2} style="stroke" strokeWidth={RING}>
              <SweepGradient c={vec(diameter / 2, diameter / 2)} colors={[...ring, ring[0]]} />
            </Circle>
          </Canvas>
        ) : null}
        <View
          style={{
            position: "absolute",
            top: (diameter - inner) / 2,
            left: (diameter - inner) / 2,
            width: inner,
            height: inner,
            borderRadius: theme.radius.full,
            backgroundColor: on ? theme.control.selected : theme.control.surface,
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          {pending ? (
            <ActivityIndicator color={ink} />
          ) : thumbnailUri ? (
            <Image source={{ uri: thumbnailUri }} accessibilityIgnoresInvertColors style={{ width: "100%", height: "100%" }} resizeMode="cover" />
          ) : icon ? (
            <Icon name={icon} color={ink} />
          ) : (
            <Text
              numberOfLines={1}
              style={{ color: ink, fontSize: theme.control.labelSize, fontWeight: theme.fontWeight.semibold, fontVariant: ["tabular-nums"] }}
            >
              {label}
            </Text>
          )}
        </View>
      </Animated.View>
    </Pressable>
  );
}
