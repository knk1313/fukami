import { Canvas, Circle, Path } from "@shopify/react-native-skia";
import { useState } from "react";
import { ActivityIndicator, Animated, Pressable } from "react-native";

import { springConfig } from "../features/motion";
import { GlassSurface } from "./GlassSurface";

import { useStageTheme } from "../theme/stage";

export type GlassIcon = "back" | "check" | "close" | "sliders" | "grid";

export interface GlassButtonProps {
  icon: GlassIcon;
  /** 読み上げの名前（「撮り直す」「保存する」） */
  accessibilityLabel: string;
  onPress: () => void;
  /** 長押し。開発用の確認などに使う */
  onLongPress?: () => void;
  disabled?: boolean;
  /** 処理中。アイコンの代わりに回る印を出し、押しても何もしない */
  pending?: boolean;
  /** 丸の直径。省くと、押せる大きさの44px。小さくしても、押せる範囲は44pxに保つ */
  size?: number;
  /** 入り切りのボタンのとき、入っているか。指定すると、読み上げではスイッチになり、入っている間は明るい面にする */
  selected?: boolean;
}

/** 20×20 の中に描く線と、つまみの円 */
const SHAPES: Record<GlassIcon, { paths: string[]; circles?: [number, number, number][] }> = {
  // 左向きの山形
  back: { paths: ["M12.5 3.5L6 10l6.5 6.5"] },
  // チェック
  check: { paths: ["M4 10.5l4.2 4.2L16.5 5.5"] },
  // ×
  close: { paths: ["M5 5l10 10M15 5L5 15"] },
  // 調整（2本の線と、つまみ）
  // グリッド（外枠と、縦横2本ずつの線）
  grid: { paths: ["M5.5 2.5h9a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-9a3 3 0 0 1 3-3z", "M8.2 2.5v15M11.8 2.5v15M2.5 8.2h15M2.5 11.8h15"] },
  sliders: { paths: ["M3 6h7M16 6h1M3 14h1M10 14h7"], circles: [[13, 6, 2.2], [7, 14, 2.2]] },
};

/**
 * 丸いアイコンのボタン。iOS の Liquid Glass のように、写真の上でも浮いて見える、半透明の丸い面にする。
 * ぼかしの部品を使わず、半透明の面と細い縁の線で近づけた fukami の部品（docs/ui.md）。大きさは44px。
 */
export function GlassButton({ icon, accessibilityLabel, onPress, disabled, pending, size, selected, onLongPress }: GlassButtonProps) {
  const theme = useStageTheme();
  const diameter = size ?? theme.hitSize;
  const slop = Math.max(0, (theme.hitSize - diameter) / 2);
  // 押している間は少し縮み、離すとバネで戻る
  const [scale] = useState(() => new Animated.Value(1));
  const press = (to: number) => Animated.spring(scale, { toValue: to, ...springConfig }).start();
  const inactive = Boolean(disabled || pending);
  return (
    <Pressable
      accessibilityRole={selected === undefined ? "button" : "switch"}
      aria-checked={selected}
      accessibilityLabel={accessibilityLabel}
      aria-disabled={inactive}
      aria-busy={Boolean(pending)}
      disabled={inactive}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => press(0.88)}
      onPressOut={() => press(1)}
      hitSlop={slop}
    >
      <Animated.View style={{ opacity: disabled && !pending ? 0.4 : 1, transform: [{ scale }] }}>
        <GlassIconSurface icon={icon} diameter={diameter} selected={selected} pending={pending} />
      </Animated.View>
    </Pressable>
  );
}

export interface GlassIconSurfaceProps {
  icon: GlassIcon;
  diameter: number;
  selected?: boolean;
  pending?: boolean;
}

/** 丸いボタンの見た目だけ（触れない）。`GlassButton`と、アイコンで開くプルダウン（`PullDownMenu`の`trigger`）で使う */
export function GlassIconSurface({ icon, diameter, selected, pending }: GlassIconSurfaceProps) {
  const theme = useStageTheme();
  const shape = SHAPES[icon];
  const iconColor = selected ? theme.glass.onForeground : theme.glass.foreground;
  return (
    <GlassSurface selected={selected} style={{ width: diameter, height: diameter, alignItems: "center", justifyContent: "center" }}>
      {pending ? (
        <ActivityIndicator color={iconColor} />
      ) : (
        <Canvas style={{ width: 20, height: 20 }} pointerEvents="none">
          {shape.paths.map((d) => (
            <Path key={d} path={d} style="stroke" strokeWidth={2} strokeCap="round" strokeJoin="round" color={iconColor} />
          ))}
          {shape.circles?.map(([cx, cy, r]) => (
            <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} style="stroke" strokeWidth={2} color={iconColor} />
          ))}
        </Canvas>
      )}
    </GlassSurface>
  );
}
