import { Canvas, LinearGradient, Rect, vec } from "@shopify/react-native-skia";
import { type ReactNode, useEffect, useState } from "react";
import { Animated, ScrollView, StyleSheet, View } from "react-native";

import { useStageTheme } from "../theme/stage";
import { ControlButton } from "./ControlButton";
import type { IconName } from "./Icon";

export interface OptionItem<T extends string> {
  value: T;
  /** 読み上げの名前（日本語） */
  accessibilityLabel: string;
  /** ボタンの中に出す、短い英語か記号 */
  label?: string;
  icon?: IconName;
  /** フィルターの札のときの輪の色 */
  ring?: readonly string[];
  disabled?: boolean;
}

export interface OptionRowProps<T extends string> {
  items: readonly OptionItem<T>[];
  /** 選んでいるもの。null なら、どれも選んでいない（自分で値を変えた「Custom」など） */
  value: T | null;
  onChange: (value: T) => void;
  /** 並びの名前。読み上げで使う */
  accessibilityLabel: string;
  /** 列に収まらないときに、横に送れるようにする。端は薄くして、続きがあることを見せる */
  scroll?: boolean;
  disabled?: boolean;
}

/** 1つだけ選べる、丸いボタンの列。選んでいるものだけを白く塗る */
export function OptionRow<T extends string>({ items, value, onChange, accessibilityLabel, scroll, disabled }: OptionRowProps<T>) {
  const theme = useStageTheme();
  const buttons = items.map((item, i) => (
    <Appear key={item.value} index={i}>
      <ControlButton
        accessibilityLabel={item.accessibilityLabel}
        label={item.label}
        icon={item.icon}
        ring={item.ring}
        selected={item.value === value}
        disabled={disabled || item.disabled}
        onPress={() => onChange(item.value)}
      />
    </Appear>
  ));
  if (!scroll) {
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={[styles.row, { gap: theme.control.rowGap }]}>
        {buttons}
      </View>
    );
  }
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ alignSelf: "stretch" }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.row, { gap: theme.control.rowGap, paddingHorizontal: theme.control.edgeFade - theme.control.rowGap }]}>
        {buttons}
      </ScrollView>
      {/* 端のボタンを、切り落とさずに薄くする */}
      <EdgeFade color={theme.stage.background} width={theme.control.edgeFade} side="left" />
      <EdgeFade color={theme.stage.background} width={theme.control.edgeFade} side="right" />
    </View>
  );
}

function EdgeFade({ color, width, side }: { color: string; width: number; side: "left" | "right" }) {
  const transparent = useStageTheme().control.transparent;
  return (
    <Canvas pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, width, [side]: 0 }}>
      <Rect x={0} y={0} width={width} height={200}>
        <LinearGradient start={vec(0, 0)} end={vec(width, 0)} colors={side === "left" ? [color, transparent] : [transparent, color]} />
      </Rect>
    </Canvas>
  );
}

/**
 * 列の中身が入れ替わったときに、少し縮んだ所から順に現す（docs/ui.md の動き）。
 * 列は中身ごとに作り直すので、作られたときに一度だけ動く
 */
export function Appear({ index, children }: { index: number; children: ReactNode }) {
  const [t] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const anim = Animated.spring(t, {
      toValue: 1,
      delay: Math.min(index, 8) * 18,
      useNativeDriver: true,
      damping: 18,
      stiffness: 320,
      mass: 0.7,
      restDisplacementThreshold: 0.01,
      restSpeedThreshold: 0.01,
    });
    anim.start();
    return () => anim.stop();
  }, [t, index]);
  return (
    <Animated.View
      style={{
        opacity: t.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: "clamp" }),
        transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] }) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
});
